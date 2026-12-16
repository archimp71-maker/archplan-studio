using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;

namespace ArchPlan.Bridge
{
    /// <summary>
    /// Converts selected Revit elements into ArchPlan "selection" polylines (meters, x=E, y=N, z=Up).
    /// Solids → outer edge loop of their top (+Z) planar faces, or of the lowest (-Z) faces if no top face exists.
    /// CurveElements → tessellated curve.
    /// </summary>
    public static class SelectionExporter
    {
        private const double M = 0.3048;

        public sealed class Export
        {
            public readonly List<Dictionary<string, object>> Polylines = new List<Dictionary<string, object>>();
            public int Faces, Curves, Elements;
        }

        public static Export Collect(Document doc, ICollection<ElementId> ids)
        {
            var ex = new Export();
            foreach (ElementId id in ids)
            {
                Element e = doc.GetElement(id);
                if (e == null) continue;
                int before = ex.Polylines.Count;
                try
                {
                    if (e is CurveElement ce)
                    {
                        Curve c = ce.GeometryCurve;
                        if (c != null) { AddCurve(ex, c); ex.Curves++; }
                    }
                    else
                    {
                        var opts = new Options { ComputeReferences = false, DetailLevel = ViewDetailLevel.Fine, IncludeNonVisibleObjects = false };
                        GeometryElement geo = e.get_Geometry(opts);
                        if (geo != null)
                        {
                            var solids = new List<Solid>();
                            var curves = new List<Curve>();
                            Walk(geo, solids, curves, 0);
                            ExportSolids(ex, solids);
                            if (solids.Count == 0)
                                foreach (Curve c in curves) { AddCurve(ex, c); ex.Curves++; }
                        }
                    }
                }
                catch (Exception) { /* skip element */ }
                if (ex.Polylines.Count > before) ex.Elements++;
            }
            return ex;
        }

        private static void Walk(GeometryElement geo, List<Solid> solids, List<Curve> curves, int depth)
        {
            if (geo == null || depth > 8) return;
            foreach (GeometryObject go in geo)
            {
                if (go is Solid s)
                {
                    if (s.Faces.Size > 0 && s.Volume > 1e-9) solids.Add(s);
                }
                else if (go is GeometryInstance gi)
                {
                    Walk(gi.GetInstanceGeometry(), solids, curves, depth + 1);
                }
                else if (go is Curve c)
                {
                    curves.Add(c);
                }
                else if (go is PolyLine pl)
                {
                    IList<XYZ> pts = pl.GetCoordinates();
                    for (int i = 0; i + 1 < pts.Count; i++)
                    {
                        try { curves.Add(Line.CreateBound(pts[i], pts[i + 1])); } catch (Exception) { }
                    }
                }
            }
        }

        private static void ExportSolids(Export ex, List<Solid> solids)
        {
            var top = new List<PlanarFace>();
            var bottom = new List<PlanarFace>();
            foreach (Solid s in solids)
            {
                foreach (Face f in s.Faces)
                {
                    if (!(f is PlanarFace pf)) continue;
                    double nz = pf.FaceNormal.Z;
                    if (nz > 0.999) top.Add(pf);
                    else if (nz < -0.999) bottom.Add(pf);
                }
            }
            List<PlanarFace> chosen = top;
            if (chosen.Count == 0 && bottom.Count > 0)
            {
                double minZ = bottom.Min(f => f.Origin.Z);
                chosen = bottom.Where(f => Math.Abs(f.Origin.Z - minZ) < 1e-6).ToList();
            }
            foreach (PlanarFace pf in chosen)
            {
                List<XYZ> outer = OuterLoopPoints(pf);
                if (outer != null && outer.Count >= 3)
                {
                    ex.Polylines.Add(MakePolyline(outer, true));
                    ex.Faces++;
                }
            }
        }

        /// <summary>Outer loop = the loop with the largest absolute projected area.</summary>
        private static List<XYZ> OuterLoopPoints(PlanarFace pf)
        {
            List<XYZ> best = null;
            double bestArea = -1;
            foreach (CurveLoop loop in pf.GetEdgesAsCurveLoops())
            {
                var pts = new List<XYZ>();
                foreach (Curve c in loop)
                {
                    IList<XYZ> tess = c.Tessellate();
                    for (int i = 0; i < tess.Count; i++)
                    {
                        XYZ p = tess[i];
                        if (pts.Count == 0 || pts[pts.Count - 1].DistanceTo(p) > 1e-6) pts.Add(p);
                    }
                }
                if (pts.Count > 1 && pts[0].DistanceTo(pts[pts.Count - 1]) < 1e-6) pts.RemoveAt(pts.Count - 1);
                double area = Math.Abs(SignedArea(pts));
                if (area > bestArea) { bestArea = area; best = pts; }
            }
            if (best != null && SignedArea(best) < 0) best.Reverse(); // CCW in plan like ArchPlan prisms
            return best;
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

        private static void AddCurve(Export ex, Curve c)
        {
            IList<XYZ> tess = c.Tessellate();
            var pts = new List<XYZ>();
            foreach (XYZ p in tess)
                if (pts.Count == 0 || pts[pts.Count - 1].DistanceTo(p) > 1e-6) pts.Add(p);
            bool closed = false;
            if (pts.Count > 2 && pts[0].DistanceTo(pts[pts.Count - 1]) < 1e-6)
            {
                pts.RemoveAt(pts.Count - 1);
                closed = true;
            }
            if (pts.Count >= 2) ex.Polylines.Add(MakePolyline(pts, closed));
        }

        private static Dictionary<string, object> MakePolyline(List<XYZ> ptsFt, bool closed)
        {
            var arr = new List<object>(ptsFt.Count);
            foreach (XYZ p in ptsFt)
                arr.Add(new List<object> { R(p.X * M), R(p.Y * M), R(p.Z * M) });
            return new Dictionary<string, object> { { "pts", arr }, { "closed", closed } };
        }

        private static double R(double v) => Math.Round(v, 4);

        public static Dictionary<string, object> ToEvent(Export ex)
        {
            string note = ex.Faces + " faces, " + ex.Curves + " curves, " + ex.Elements + " elements";
            return new Dictionary<string, object>
            {
                { "host", "revit" },
                { "type", "selection" },
                { "data", new Dictionary<string, object> { { "polylines", ex.Polylines }, { "note", note } } },
            };
        }
    }
}
