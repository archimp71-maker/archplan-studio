using System;
using System.Collections.Generic;
using System.IO;
using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;

namespace ArchPlan.Bridge
{
    internal static class CommandHelper
    {
        public static Result RunBuild(ExternalCommandData data, string[] groups, string titleKo)
        {
            Document doc = data.Application.ActiveUIDocument != null ? data.Application.ActiveUIDocument.Document : null;
            if (doc == null || doc.IsFamilyDocument)
            {
                TaskDialog.Show("ArchPlan Bridge", "프로젝트 문서(.rvt)를 연 상태에서 실행하세요.\n(Open a Revit project document first.)");
                return Result.Cancelled;
            }
            try
            {
                string json = null;
                bool offline = false;
                try
                {
                    json = BridgeClient.GetSceneJson(groups);
                }
                catch (Exception)
                {
                    json = BridgeClient.ReadSceneFile();
                    offline = true;
                    if (string.IsNullOrEmpty(json))
                    {
                        TaskDialog.Show(
                            "ArchPlan Bridge",
                            "ArchPlan Studio 앱에 연결할 수 없으며 오프라인 파일도 없습니다.\n" +
                            "경로: " + BridgeClient.SceneFile + "\n" +
                            "ArchPlan Studio를 먼저 실행한 뒤 다시 시도하세요.");
                        return Result.Failed;
                    }
                }
                var scene = MiniJson.Parse(json) as Dictionary<string, object>;
                if (scene == null)
                {
                    TaskDialog.Show("ArchPlan Bridge", "씬(JSON) 형식이 올바르지 않습니다.");
                    return Result.Failed;
                }
                var res = SceneBuilder.Build(doc, scene, groups, true);
                if (!offline) BridgeClient.SendHello();
                string header = titleKo + (offline ? " (오프라인 scene.json)" : " (포트 " + BridgeClient.CurrentPort + ")");
                TaskDialog.Show("ArchPlan Bridge — " + header, res.SummaryKo());
                return Result.Succeeded;
            }
            catch (Exception ex)
            {
                TaskDialog.Show("ArchPlan Bridge 오류", ex.Message);
                return Result.Failed;
            }
        }
    }

    [Transaction(TransactionMode.ReadOnly)]
    public sealed class ConnectCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            var health = BridgeClient.Discover();
            if (health == null)
            {
                bool hasFile = File.Exists(BridgeClient.SceneFile);
                TaskDialog.Show(
                    "ArchPlan Bridge — 연결 확인 (Connect)",
                    "실행 중인 ArchPlan Studio를 찾지 못했습니다 (127.0.0.1:47800~47809).\n\n" +
                    (hasFile
                        ? "오프라인 씬 파일은 있습니다: " + BridgeClient.SceneFile + "\n[파일에서 불러오기]로 빌드할 수 있습니다."
                        : "ArchPlan Studio EXE를 실행한 뒤 다시 시도하세요."));
                return Result.Succeeded;
            }
            BridgeClient.SendHello();
            string ver = MiniJson.GetString(health, "version", "");
            long rev = (long)MiniJson.GetDouble(health, "revision", 0);
            TaskDialog.Show(
                "ArchPlan Bridge — 연결됨 (Connected)",
                "ArchPlan Studio v" + ver + " 연결 성공\n" +
                "포트: 127.0.0.1:" + BridgeClient.CurrentPort + "\n" +
                "씬 리비전: #" + rev + "\n" +
                "라이브 링크: " + (App.LiveLink != null && App.LiveLink.Enabled ? "ON" : "OFF"));
            return Result.Succeeded;
        }
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class BuildAllCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) =>
            CommandHelper.RunBuild(data, null, "전체 빌드 (Build All)");
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class BuildSiteCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) =>
            CommandHelper.RunBuild(data, new[] { "site" }, "대지분석 (Site)");
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class BuildMassCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) =>
            CommandHelper.RunBuild(data, new[] { "mass" }, "매스스터디 (Mass)");
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class BuildZoningCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) =>
            CommandHelper.RunBuild(data, new[] { "zoning" }, "조닝 (Zoning)");
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class BuildProgramCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) =>
            CommandHelper.RunBuild(data, new[] { "program" }, "스페이스 프로그램 (Program)");
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class BuildPlanCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) =>
            CommandHelper.RunBuild(data, new[] { "plan" }, "단선 평면 (Plan)");
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class BuildStudyCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) =>
            CommandHelper.RunBuild(data, new[] { "study" }, "스케치 스터디 (Study)");
    }

    [Transaction(TransactionMode.ReadOnly)]
    public sealed class ToggleLiveLinkCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            if (App.LiveLink == null) return Result.Failed;
            bool on = App.LiveLink.Toggle();
            App.UpdateLiveLinkLabel(on);
            TaskDialog.Show(
                "ArchPlan Bridge — 라이브 링크",
                on
                    ? "라이브 링크를 켰습니다 (ON).\nArchPlan Studio에서 [Revit에 보내기]를 누르면 2초 안에 자동 반영됩니다."
                    : "라이브 링크를 껐습니다 (OFF).");
            return Result.Succeeded;
        }
    }

    [Transaction(TransactionMode.ReadOnly)]
    public sealed class SendSelectionCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            UIDocument uidoc = data.Application.ActiveUIDocument;
            if (uidoc == null || uidoc.Document == null)
            {
                TaskDialog.Show("ArchPlan Bridge", "열린 문서가 없습니다.");
                return Result.Cancelled;
            }
            var ids = uidoc.Selection.GetElementIds();
            if (ids == null || ids.Count == 0)
            {
                TaskDialog.Show("ArchPlan Bridge — 선택 영역 보내기", "먼저 Revit에서 매스·모델선·요소를 선택한 뒤 다시 실행하세요.");
                return Result.Cancelled;
            }
            var ex = SelectionExporter.Collect(uidoc.Document, ids);
            if (ex.Polylines.Count == 0)
            {
                TaskDialog.Show("ArchPlan Bridge — 선택 영역 보내기", "선택한 요소에서 추출할 수 있는 면/곡선이 없습니다.");
                return Result.Cancelled;
            }
            bool sent = BridgeClient.PostEvent(SelectionExporter.ToEvent(ex));
            TaskDialog.Show(
                "ArchPlan Bridge — 선택 영역 보내기",
                sent
                    ? string.Format("ArchPlan Studio로 폴리선 {0}개 (요소 {1}개) 전송 완료.", ex.Polylines.Count, ex.Elements)
                    : "ArchPlan Studio에 연결할 수 없습니다. 앱이 실행 중인지 확인하세요.");
            return sent ? Result.Succeeded : Result.Failed;
        }
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class LoadFileCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            Document doc = data.Application.ActiveUIDocument != null ? data.Application.ActiveUIDocument.Document : null;
            if (doc == null || doc.IsFamilyDocument)
            {
                TaskDialog.Show("ArchPlan Bridge", "프로젝트 문서(.rvt)를 연 상태에서 실행하세요.");
                return Result.Cancelled;
            }
            string path = BridgeClient.SceneFile;
            if (!File.Exists(path))
            {
                TaskDialog.Show("ArchPlan Bridge — 파일에서 불러오기", "오프라인 씬 파일이 없습니다:\n" + path);
                return Result.Cancelled;
            }
            try
            {
                string json = BridgeClient.ReadSceneFile();
                var scene = MiniJson.Parse(json) as Dictionary<string, object>;
                var res = SceneBuilder.Build(doc, scene, null, true);
                TaskDialog.Show("ArchPlan Bridge — 파일에서 불러오기", path + "\n\n" + res.SummaryKo());
                return Result.Succeeded;
            }
            catch (Exception ex)
            {
                TaskDialog.Show("ArchPlan Bridge 오류", ex.Message);
                return Result.Failed;
            }
        }
    }

    [Transaction(TransactionMode.Manual)]
    public sealed class ClearAllCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            Document doc = data.Application.ActiveUIDocument != null ? data.Application.ActiveUIDocument.Document : null;
            if (doc == null) return Result.Cancelled;
            var td = new TaskDialog("ArchPlan Bridge — 요소 지우기")
            {
                MainInstruction = "ArchPlan이 생성한 모든 요소를 삭제할까요?",
                MainContent = "직접 작성한 Revit 모델 요소는 건드리지 않습니다.",
                CommonButtons = TaskDialogCommonButtons.Yes | TaskDialogCommonButtons.No,
            };
            if (td.Show() != TaskDialogResult.Yes) return Result.Cancelled;
            int n = SceneBuilder.Clear(doc, SceneBuilder.AllGroups);
            TaskDialog.Show("ArchPlan Bridge", "ArchPlan 요소 " + n + "개를 삭제했습니다.");
            return Result.Succeeded;
        }
    }
}
