using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Autodesk.Revit.DB;

namespace ArchPlan.Bridge
{
    /// <summary>Counters / summary for one build.</summary>
    public sealed class BuildResult
    {
        public int Prisms, Plines, PlineModelCurves, Texts, Levels, Deleted;
        public int SkippedPrisms, SkippedPlines, SkippedTexts;
        public readonly List<string> Groups = new List<string>();
        public readonly List<string> Errors = new List<string>();

        public int Built => Prisms + Plines + PlineModelCurves + Texts + Levels;

        public string Summary()
        {
            var parts = new List<string>();
            parts.Add("built " + Built.ToString(CultureInfo.InvariantCulture) + " items");
            parts.Add("prism " + Prisms);
            parts.Add("pline " + (Plines + PlineModelCurves));
            parts.Add("text " + Texts);
            if (Levels > 0) parts.Add("levels " + Levels);
            if (Deleted > 0) parts.Add("deleted " + Deleted);
            int skipped = SkippedPrisms + SkippedPlines + SkippedTexts;
            if (skipped > 0)
                parts.Add("skipped " + skipped + " (prism " + SkippedPrisms + ", pline " + SkippedPlines + ", text " + SkippedTexts + ")");
            if (Groups.Count > 0) parts.Add("groups " + string.Join(",", Groups));
            return string.Join(", ", parts);
        }

        public string SummaryKo()
        {
            int skipped = SkippedPrisms + SkippedPlines + SkippedTexts;
            string s = "생성 " + Built + "개 (매스/솔리드 " + Prisms + ", 선 " + (Plines + PlineModelCurves) +
                       ", 문자 " + Texts + ", 레벨 " + Levels + ")";
            if (Deleted > 0) s += "\n이전 ArchPlan 요소 삭제: " + Deleted + "개";
            if (skipped > 0)
                s += "\n건너뜀(Skipped) " + skipped + "개 — 솔리드 " + SkippedPrisms + ", 선 " + SkippedPlines + ", 문자 " + SkippedTexts +
                     (SkippedTexts > 0 ? "\n(문자는 평면 뷰(ViewPlan)가 활성일 때만 생성됩니다 / text needs an active plan view)" : "");
            if (Groups.Count > 0) s += "\n그룹(Groups): " + string.Join(", ", Groups);
            if (Errors.Count > 0) s += "\n\n오류(Errors):\n" + string.Join("\n", Errors.Take(8));
            return s;
        }
    }

    /// <summary>
    /// Builds an ArchPlan BridgeScene (archplan.scene/1) into a Revit document (BRIDGE_PROTOCOL.md §6).
    /// Must be called in a valid Revit API context (IExternalCommand / IExternalEventHandler).
    /// </summary>
    public static class SceneBuilder
    {
        public const string AppId = "ArchPlan";
        public const string TransactionName = "ArchPlan 빌드";
        public const string TextTypePrefix = "ArchPlan_";
        public const double FeetPerMeter = 1.0 / 0.3048;

        public static readonly string[] AllGroups = { "site", "mass", "zoning", "program", "plan", "study" };

        public static readonly Dictionary<string, string> LayerPrefix = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            { "site", "AP_SITE_" }, { "mass", "AP_MASS_" }, { "zoning", "AP_ZONE_" },
            { "program", "AP_PROG_" }, { "plan", "AP_PLAN_" }, { "study", "AP_STUDY_" },
        };

        public static double Ft(double meters) => meters * FeetPerMeter;

        // ------------------------------------------------------------------ public API

        /// <summary>
        /// Builds the scene into the document inside ONE transaction named "ArchPlan 빌드".
        /// groupsToClear: groups whose previous ArchPlan elements are deleted first (null = groups found in the scene).
        /// </summary>
        public static BuildResult Build(Document doc, Dictionary<string, object> scene, IList<string> requestedGroups, bool clear)
        {
            if (doc == null) throw new InvalidOperationException("열린 문서가 없습니다 (no active document).");
            if (doc.IsReadOnly) throw new InvalidOperationException("문서가 읽기 전용입니다 (document is read-only).");
            if (scene == null) throw new InvalidOperationException("씬 데이터가 없습니다 (empty scene).");

            string schema = MiniJson.GetString(scene, "schema", "");
            if (schema.Length > 0 && !schema.StartsWith("archplan.scene/", StringComparison.Ordinal))
                throw new InvalidOperationException("알 수 없는 스키마 (unknown schema): " + schema);

            var result = new BuildResult();
            var groups = MiniJson.GetArray(scene, "groups") ?? new List<object>();

            var sceneGroupIds = new List<string>();
            foreach (object g in groups)
            {
                string id = MiniJson.GetString(MiniJson.AsObject(g), "id");
                if (!string.IsNullOrEmpty(id)) sceneGroupIds.Add(id);
            }
            var filter = (requestedGroups != null && requestedGroups.Count > 0)
                ? new HashSet<string>(requestedGroups, StringComparer.Ordinal)
                : null;

            using (var t = new Transaction(doc, TransactionName))
            {
                t.Start();
                SuppressWarnings(t);

                if (clear)
                {
                    var toClear = new HashSet<string>(sceneGroupIds, StringComparer.Ordinal);
                    if (filter != null) foreach (string g in filter) toClear.Add(g);
                    foreach (string g in toClear)
                        if (filter == null || filter.Contains(g)) result.Deleted += DeleteGroupElements(doc, g);
                }

                var ctx = new BuildContext(doc);
                foreach (object go in groups)
                {
                    var group = MiniJson.AsObject(go);
                    string gid = MiniJson.GetString(group, "id");
                    if (string.IsNullOrEmpty(gid)) continue;
                    if (filter != null && !filter.Contains(gid)) continue;
                    result.Groups.Add(gid);
                    BuildGroup(ctx, group, gid, result);
                }

                t.Commit();
            }
            return result;
        }

        /// <summary>Deletes ArchPlan elements of the given groups inside its own transaction.</summary>
        public static int Clear(Document doc, IEnumerable<string> groups)
        {
            int n = 0;
            using (var t = new Transaction(doc, TransactionName))
            {
                t.Start();
                SuppressWarnings(t);
                foreach (string g in groups) n += DeleteGroupElements(doc, g);
                t.Commit();
            }
            return n;
        }

        // ------------------------------------------------------------------ deletion

        /// <summary>
        /// Deletes only what ArchPlan created for one group:
        /// DirectShapes (ApplicationId "ArchPlan", ApplicationDataId "&lt;group&gt;|…"),
        /// fallback ModelCurves whose line style is a layer of that group (AP_SITE_* …),
        /// TextNotes whose type is "ArchPlan_&lt;layer of that group&gt;". Levels are never deleted.
        /// </summary>
        public static int DeleteGroupElements(Document doc, string group)
        {
            var ids = new List<ElementId>();
            string dataPrefix = group + "|";

            foreach (DirectShape ds in new FilteredElementCollector(doc).OfClass(typeof(DirectShape)).Cast<DirectShape>())
            {
                string appId = SafeGet(() => ds.ApplicationId);
                string dataId = SafeGet(() => ds.ApplicationDataId);
                if (appId == AppId && dataId != null && dataId.StartsWith(dataPrefix, StringComparison.Ordinal))
                    ids.Add(ds.Id);
            }

            string layerPrefix;
            if (LayerPrefix.TryGetValue(group, out layerPrefix))
            {
                foreach (CurveElement ce in new FilteredElementCollector(doc).OfClass(typeof(CurveElement)).Cast<CurveElement>())
                {
                    if (ce.CurveElementType != CurveElementType.ModelCurve) continue;
                    string style = SafeGet(() => ce.LineStyle != null ? ce.LineStyle.Name : null);
                    if (style != null && style.StartsWith(layerPrefix, StringComparison.Ordinal)) ids.Add(ce.Id);
                }

                string textPrefix = TextTypePrefix + layerPrefix;
                foreach (TextNote tn in new FilteredElementCollector(doc).OfClass(typeof(TextNote)).Cast<TextNote>())
                {
                    string typeName = SafeGet(() => tn.TextNoteType != null ? tn.TextNoteType.Name : null);
                    if (typeName != null && typeName.StartsWith(textPrefix, StringComparison.Ordinal)) ids.Add(tn.Id);
                }
            }

            if (ids.Count == 0) return 0;
            int deleted = 0;
            try
            {
                deleted = doc.Delete(ids).Count;
            }
            catch (Exception)
            {
                foreach (ElementId id in ids)
                {
                    try { doc.Delete(id); deleted++; } catch (Exception) { /* already gone */ }
                }
            }
            return deleted;
        }

        // ------------------------------------------------------------------ building

        private sealed class BuildContext
        {
            public readonly Document Doc;
            public readonly double ShortTol;
            public readonly View ActiveView;
            public readonly Dictionary<string, ElementId> Materials = new Dictionary<string, ElementId>(StringComparer.Ordinal);
            public readonly Dictionary<string, ElementId> LineStyles = new Dictionary<string, ElementId>(StringComparer.Ordinal);
            public readonly Dictionary<string, ElementId> TextTypes = new Dictionary<string, ElementId>(StringComparer.Ordinal);
            public readonly Dictionary<string, SketchPlane> HorizontalPlanes = new Dictionary<string, SketchPlane>(StringComparer.Ordinal);

            public BuildContext(Document doc)
            {
                Doc = doc;
                ShortTol = doc.Application.ShortCurveTolerance;
                View av = null;
                try { av = doc.ActiveView; } catch (Exception) { }
                ActiveView = av;
            }
        }

        private static void BuildGroup(BuildContext ctx, Dictionary<string, object> group, string gid, BuildResult result)
        {
            if (gid == "mass")
            {
                var levels = MiniJson.GetArray(group, "levels");
                if (levels != null) result.Levels += EnsureLevels(ctx.Doc, levels, result);
            }

            var categoryId = new ElementId(gid == "mass" ? BuiltInCategory.OST_Mass : BuiltInCategory.OST_GenericModel);
            var curveCategoryId = new ElementId(BuiltInCategory.OST_GenericModel);

            var layers = MiniJson.GetArray(group, "layers") ?? new List<object>();
            foreach (object lo in layers)
            {
                var layer = MiniJson.AsObject(lo);
                if (layer == null) continue;
                string layerName = MiniJson.GetString(layer, "name", "AP_UNNAMED");
                Color color = ReadColor(layer);
                double alpha = MiniJson.GetDouble(layer, "alpha", 1.0);
                if (alpha < 0) alpha = 0;
                if (alpha > 1) alpha = 1;

                var items = MiniJson.GetArray(layer, "items") ?? new List<object>();
                for (int i = 0; i < items.Count; i++)
                {
                    var item = MiniJson.AsObject(items[i]);
                    if (item == null) continue;
                    string kind = MiniJson.GetString(item, "t", "");
                    string dataId = gid + "|" + layerName + "|" + i.ToString(CultureInfo.InvariantCulture);
                    string name = MiniJson.GetString(item, "name");
                    try
                    {
                        switch (kind)
                        {
                            case "prism":
                                if (BuildPrism(ctx, item, categoryId, dataId, name, layerName, color, alpha)) result.Prisms++;
                                else result.SkippedPrisms++;
                                break;
                            case "pline":
                                BuildPline(ctx, item, curveCategoryId, dataId, name, layerName, color, result);
                                break;
                            case "text":
                                if (BuildText(ctx, item, layerName, color)) result.Texts++;
                                else result.SkippedTexts++;
                                break;
                        }
                    }
                    catch (Exception ex)
                    {
                        if (kind == "prism") result.SkippedPrisms++;
                        else if (kind == "pline") result.SkippedPlines++;
                        else if (kind == "text") result.SkippedTexts++;
                        if (result.Errors.Count < 50) result.Errors.Add(dataId + ": " + ex.Message);
                    }
                }
            }
        }

        private static Color ReadColor(Dictionary<string, object> layer)
        {
            var c = MiniJson.GetArray(layer, "color");
            byte r = 128, g = 128, b = 128;
            if (c != null && c.Count >= 3)
            {
                r = ClampByte(MiniJson.ToDouble(c[0], 128));
                g = ClampByte(MiniJson.ToDouble(c[1], 128));
                b = ClampByte(MiniJson.ToDouble(c[2], 128));
            }
            return new Color(r, g, b);
        }

        private static byte ClampByte(double v)
        {
            if (double.IsNaN(v)) return 0;
            return (byte)Math.Max(0, Math.Min(255, Math.Round(v)));
        }

        // ---- prism ----------------------------------------------------------------

        private static bool BuildPrism(BuildContext ctx, Dictionary<string, object> item, ElementId categoryId,
            string dataId, string name, string layerName, Color color, double alpha)
        {
            var ptsRaw = MiniJson.GetArray(item, "pts");
            if (ptsRaw == null || ptsRaw.Count < 3) return false;
            double z0 = MiniJson.GetDouble(item, "z0", 0);
            double z1 = MiniJson.GetDouble(item, "z1", z0);
            double height = Ft(z1 - z0);
            if (!(height > ctx.ShortTol)) return false;
            double zFt = Ft(z0);

            var pts = new List<XYZ>();
            foreach (object po in ptsRaw)
            {
                var p = po as List<object>;
                if (p == null || p.Count < 2) continue;
                double x = MiniJson.ToDouble(p[0], double.NaN), y = MiniJson.ToDouble(p[1], double.NaN);
                if (double.IsNaN(x) || double.IsNaN(y)) continue;
                pts.Add(new XYZ(Ft(x), Ft(y), zFt));
            }
            pts = CleanPolygon(pts, ctx.ShortTol);
            if (pts.Count < 3) return false;
            if (SignedArea(pts) < 0) pts.Reverse(); // ensure CCW (normal +Z)
            if (Math.Abs(SignedArea(pts)) < ctx.ShortTol * ctx.ShortTol) return false;

            var loop = new CurveLoop();
            for (int i = 0; i < pts.Count; i++)
                loop.Append(Line.CreateBound(pts[i], pts[(i + 1) % pts.Count]));

            ElementId materialId = GetOrCreateMaterial(ctx, layerName, color, alpha);
            Solid solid = GeometryCreationUtilities.CreateExtrusionGeometry(
                new List<CurveLoop> { loop }, XYZ.BasisZ, height,
                new SolidOptions(materialId, ElementId.InvalidElementId));
            if (solid == null || solid.Volume <= 0) return false;

            DirectShape ds = DirectShape.CreateElement(ctx.Doc, categoryId);
            ds.ApplicationId = AppId;
            ds.ApplicationDataId = dataId;
            ds.SetShape(new List<GeometryObject> { solid });
            TrySetName(ds, name ?? layerName);
            return true;
        }

        /// <summary>Removes consecutive (and closing) points closer than tol.</summary>
        private static List<XYZ> CleanPolygon(List<XYZ> pts, double tol)
        {
            var outPts = new List<XYZ>();
            foreach (XYZ p in pts)
                if (outPts.Count == 0 || outPts[outPts.Count - 1].DistanceTo(p) >= tol) outPts.Add(p);
            while (outPts.Count > 1 && outPts[outPts.Count - 1].DistanceTo(outPts[0]) < tol)
                outPts.RemoveAt(outPts.Count - 1);
            return outPts;
        }

        private static double SignedArea(List<XYZ> pts)
        {
            double a = 0;
            for (int i = 0; i < pts.Count; i++)
            {
                XYZ p = pts[i], q = pts[(i + 1) % pts.Count];
                a += p.X * q.Y - q.X * p.Y;
            }
            return a * 0.5;
        }

        private static ElementId GetOrCreateMaterial(BuildContext ctx, string layerName, Color color, double alpha)
        {
            ElementId id;
            if (ctx.Materials.TryGetValue(layerName, out id)) return id;

            Material mat = new FilteredElementCollector(ctx.Doc).OfClass(typeof(Material)).Cast<Material>()
                .FirstOrDefault(m => m.Name == layerName);
            if (mat == null)
            {
                try
                {
                    ElementId newId = Material.Create(ctx.Doc, layerName);
                    mat = ctx.Doc.GetElement(newId) as Material;
                }
                catch (Exception) { mat = null; }
            }
            if (mat != null)
            {
                try
                {
                    mat.Color = color;
                    mat.Transparency = (int)Math.Round((1.0 - alpha) * 100.0);
                }
                catch (Exception) { /* keep whatever the material has */ }
                id = mat.Id;
            }
            else id = ElementId.InvalidElementId;
            ctx.Materials[layerName] = id;
            return id;
        }

        private static void TrySetName(Element e, string name)
        {
            if (string.IsNullOrEmpty(name)) return;
            try { e.Name = name; } catch (Exception) { /* not settable on this element/version */ }
        }

        // ---- pline ----------------------------------------------------------------

        private static void BuildPline(BuildContext ctx, Dictionary<string, object> item, ElementId categoryId,
            string dataId, string name, string layerName, Color color, BuildResult result)
        {
            var ptsRaw = MiniJson.GetArray(item, "pts");
            bool closed = MiniJson.GetBool(item, "closed");
            var pts = new List<XYZ>();
            if (ptsRaw != null)
            {
                foreach (object po in ptsRaw)
                {
                    var p = po as List<object>;
                    if (p == null || p.Count < 2) continue;
                    double x = MiniJson.ToDouble(p[0], double.NaN), y = MiniJson.ToDouble(p[1], double.NaN);
                    double z = p.Count >= 3 ? MiniJson.ToDouble(p[2], 0) : 0;
                    if (double.IsNaN(x) || double.IsNaN(y)) continue;
                    pts.Add(new XYZ(Ft(x), Ft(y), Ft(z)));
                }
            }
            var lines = new List<Line>();
            for (int i = 0; i + 1 < pts.Count; i++)
                if (pts[i].DistanceTo(pts[i + 1]) >= ctx.ShortTol) lines.Add(Line.CreateBound(pts[i], pts[i + 1]));
            if (closed && pts.Count > 2 && pts[pts.Count - 1].DistanceTo(pts[0]) >= ctx.ShortTol)
                lines.Add(Line.CreateBound(pts[pts.Count - 1], pts[0]));
            if (lines.Count == 0) { result.SkippedPlines++; return; }

            // 1) DirectShape with curve geometry (preferred: same cleanup path as prisms)
            DirectShape ds = null;
            try
            {
                var geo = new List<GeometryObject>();
                foreach (Line l in lines) geo.Add(l);
                ds = DirectShape.CreateElement(ctx.Doc, categoryId);
                ds.ApplicationId = AppId;
                ds.ApplicationDataId = dataId;
                ds.SetShape(geo);
                TrySetName(ds, name ?? layerName);
                result.Plines++;
                return;
            }
            catch (Exception)
            {
                if (ds != null)
                {
                    try { ctx.Doc.Delete(ds.Id); } catch (Exception) { }
                }
            }

            // 2) Fallback: model lines with a line style named after the layer (deleted by style prefix on rebuild)
            ElementId styleId = GetOrCreateLineStyle(ctx, layerName, color);
            GraphicsStyle style = styleId != ElementId.InvalidElementId ? ctx.Doc.GetElement(styleId) as GraphicsStyle : null;
            int made = 0;
            foreach (Line l in lines)
            {
                try
                {
                    SketchPlane sp = GetSketchPlaneFor(ctx, l);
                    ModelCurve mc = ctx.Doc.Create.NewModelCurve(l, sp);
                    if (style != null)
                    {
                        try { mc.LineStyle = style; } catch (Exception) { }
                    }
                    made++;
                }
                catch (Exception) { }
            }
            if (made > 0) result.PlineModelCurves++;
            else result.SkippedPlines++;
        }

        private static SketchPlane GetSketchPlaneFor(BuildContext ctx, Line l)
        {
            XYZ p0 = l.GetEndPoint(0), p1 = l.GetEndPoint(1);
            XYZ d = p1 - p0;
            if (Math.Abs(d.Z) < 1e-9)
            {
                string key = Math.Round(p0.Z, 6).ToString(CultureInfo.InvariantCulture);
                SketchPlane sp;
                if (!ctx.HorizontalPlanes.TryGetValue(key, out sp) || !sp.IsValidObject)
                {
                    sp = SketchPlane.Create(ctx.Doc, Plane.CreateByNormalAndOrigin(XYZ.BasisZ, new XYZ(0, 0, p0.Z)));
                    ctx.HorizontalPlanes[key] = sp;
                }
                return sp;
            }
            XYZ horiz = d.CrossProduct(XYZ.BasisZ);
            XYZ normal = horiz.GetLength() < 1e-9 ? XYZ.BasisX : d.CrossProduct(horiz).Normalize();
            return SketchPlane.Create(ctx.Doc, Plane.CreateByNormalAndOrigin(normal, p0));
        }

        private static ElementId GetOrCreateLineStyle(BuildContext ctx, string layerName, Color color)
        {
            ElementId id;
            if (ctx.LineStyles.TryGetValue(layerName, out id)) return id;
            id = ElementId.InvalidElementId;
            try
            {
                Category lines = ctx.Doc.Settings.Categories.get_Item(BuiltInCategory.OST_Lines);
                Category sub = null;
                foreach (Category c in lines.SubCategories)
                    if (c.Name == layerName) { sub = c; break; }
                if (sub == null) sub = ctx.Doc.Settings.Categories.NewSubcategory(lines, layerName);
                try { sub.LineColor = color; } catch (Exception) { }
                GraphicsStyle gs = sub.GetGraphicsStyle(GraphicsStyleType.Projection);
                if (gs != null) id = gs.Id;
            }
            catch (Exception) { }
            ctx.LineStyles[layerName] = id;
            return id;
        }

        // ---- text -----------------------------------------------------------------

        private static bool BuildText(BuildContext ctx, Dictionary<string, object> item, string layerName, Color color)
        {
            var plan = ctx.ActiveView as ViewPlan;
            if (plan == null || plan.IsTemplate) return false;
            string text = MiniJson.GetString(item, "text");
            if (string.IsNullOrWhiteSpace(text)) return false;
            var at = MiniJson.GetArray(item, "at");
            if (at == null || at.Count < 2) return false;
            double h = MiniJson.GetDouble(item, "h", 1.0);

            double elev = 0;
            try { if (plan.GenLevel != null) elev = plan.GenLevel.Elevation; } catch (Exception) { }
            var pos = new XYZ(Ft(MiniJson.ToDouble(at[0])), Ft(MiniJson.ToDouble(at[1])), elev);

            ElementId typeId = GetOrCreateTextType(ctx, layerName, color, h, plan);
            if (typeId == ElementId.InvalidElementId) return false;
            TextNote.Create(ctx.Doc, plan.Id, pos, text, typeId);
            return true;
        }

        private static ElementId GetOrCreateTextType(BuildContext ctx, string layerName, Color color, double hMeters, View view)
        {
            ElementId id;
            if (ctx.TextTypes.TryGetValue(layerName, out id)) return id;
            id = ElementId.InvalidElementId;
            string typeName = TextTypePrefix + layerName;
            try
            {
                TextNoteType tt = new FilteredElementCollector(ctx.Doc).OfClass(typeof(TextNoteType)).Cast<TextNoteType>()
                    .FirstOrDefault(x => x.Name == typeName);
                if (tt == null)
                {
                    ElementId defId = ctx.Doc.GetDefaultElementTypeId(ElementTypeGroup.TextNoteType);
                    TextNoteType baseType = defId != ElementId.InvalidElementId ? ctx.Doc.GetElement(defId) as TextNoteType : null;
                    if (baseType == null)
                        baseType = new FilteredElementCollector(ctx.Doc).OfClass(typeof(TextNoteType)).Cast<TextNoteType>().FirstOrDefault();
                    if (baseType == null) { ctx.TextTypes[layerName] = id; return id; }
                    tt = baseType.Duplicate(typeName) as TextNoteType;
                }
                if (tt != null)
                {
                    // TEXT_SIZE is paper height: model height / view scale (clamped 1.5 mm … 20 mm).
                    int scale = 100;
                    try { scale = Math.Max(1, view.Scale); } catch (Exception) { }
                    double paperMm = hMeters * 1000.0 / scale;
                    paperMm = Math.Max(1.5, Math.Min(20.0, paperMm));
                    TrySetParam(tt, BuiltInParameter.TEXT_SIZE, paperMm / 304.8);
                    TrySetParam(tt, BuiltInParameter.LINE_COLOR, color.Red + (color.Green << 8) + (color.Blue << 16));
                    TrySetParam(tt, BuiltInParameter.TEXT_FONT, "Malgun Gothic");
                    id = tt.Id;
                }
            }
            catch (Exception) { id = ElementId.InvalidElementId; }
            ctx.TextTypes[layerName] = id;
            return id;
        }

        private static void TrySetParam(Element e, BuiltInParameter bip, double value)
        {
            try { Parameter p = e.get_Parameter(bip); if (p != null && !p.IsReadOnly) p.Set(value); } catch (Exception) { }
        }

        private static void TrySetParam(Element e, BuiltInParameter bip, int value)
        {
            try { Parameter p = e.get_Parameter(bip); if (p != null && !p.IsReadOnly) p.Set(value); } catch (Exception) { }
        }

        private static void TrySetParam(Element e, BuiltInParameter bip, string value)
        {
            try { Parameter p = e.get_Parameter(bip); if (p != null && !p.IsReadOnly) p.Set(value); } catch (Exception) { }
        }

        // ---- levels ---------------------------------------------------------------

        private static int EnsureLevels(Document doc, List<object> levels, BuildResult result)
        {
            var existing = new HashSet<string>(
                new FilteredElementCollector(doc).OfClass(typeof(Level)).Cast<Level>().Select(l => l.Name),
                StringComparer.Ordinal);
            int created = 0;
            foreach (object lo in levels)
            {
                var lv = MiniJson.AsObject(lo);
                string name = MiniJson.GetString(lv, "name");
                if (string.IsNullOrWhiteSpace(name) || existing.Contains(name)) continue;
                try
                {
                    Level level = Level.Create(doc, Ft(MiniJson.GetDouble(lv, "z", 0)));
                    try { level.Name = name; } catch (Exception) { }
                    existing.Add(name);
                    created++;
                }
                catch (Exception ex)
                {
                    if (result.Errors.Count < 50) result.Errors.Add("level " + name + ": " + ex.Message);
                }
            }
            return created;
        }

        // ---- misc -----------------------------------------------------------------

        private static string SafeGet(Func<string> f)
        {
            try { return f(); } catch (Exception) { return null; }
        }

        /// <summary>Deletes warnings so a build never stops on modal warning dialogs (errors still roll back).</summary>
        private static void SuppressWarnings(Transaction t)
        {
            FailureHandlingOptions opts = t.GetFailureHandlingOptions();
            opts.SetFailuresPreprocessor(new WarningSwallower());
            t.SetFailureHandlingOptions(opts);
        }

        private sealed class WarningSwallower : IFailuresPreprocessor
        {
            public FailureProcessingResult PreprocessFailures(FailuresAccessor accessor)
            {
                foreach (FailureMessageAccessor f in accessor.GetFailureMessages())
                    if (f.GetSeverity() == FailureSeverity.Warning) accessor.DeleteWarning(f);
                return FailureProcessingResult.Continue;
            }
        }

        /// <summary>Parses group ids from a comma list or JSON array object.</summary>
        public static List<string> ReadGroupList(object v)
        {
            var list = new List<string>();
            if (v is List<object> arr)
            {
                foreach (object o in arr)
                    if (o is string s && s.Length > 0) list.Add(s);
            }
            else if (v is string str)
            {
                foreach (string s in str.Split(','))
                    if (s.Trim().Length > 0) list.Add(s.Trim());
            }
            return list;
        }
    }
}
