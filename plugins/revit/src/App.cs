using System;
using System.Reflection;
using Autodesk.Revit.UI;

namespace ArchPlan.Bridge
{
    /// <summary>
    /// Revit IExternalApplication entry point. Creates the "ArchPlan" ribbon tab and "3D 연동" panel.
    /// Supports Revit 2022–2024 (net48) and Revit 2025–2026 (net8.0-windows).
    /// </summary>
    public sealed class App : IExternalApplication
    {
        public const string TabName = "ArchPlan";
        public const string PanelName = "3D 연동";

        public static LiveLinkController LiveLink { get; private set; }
        private static PushButton _liveLinkButton;

        public Result OnStartup(UIControlledApplication app)
        {
            try
            {
                BridgeClient.Product = "Revit " + app.ControlledApplication.VersionNumber;
            }
            catch (Exception)
            {
                BridgeClient.Product = "Revit";
            }

            LiveLink = new LiveLinkController();
            LiveLink.Initialize();

            try { app.CreateRibbonTab(TabName); }
            catch (Exception) { /* tab already exists */ }

            RibbonPanel panel = app.CreateRibbonPanel(TabName, PanelName);
            string asm = Assembly.GetExecutingAssembly().Location;

            panel.AddItem(Btn("AP_Connect", "연결 확인\n(Connect)", asm, typeof(ConnectCommand),
                "실행 중인 ArchPlan Studio와 로컬 브리지 연결을 확인합니다."));
            panel.AddItem(Btn("AP_BuildAll", "전체 빌드\n(Build All)", asm, typeof(BuildAllCommand),
                "대지·매스·조닝·스페이스프로그램·평면·스케치 스터디를 모두 생성합니다."));
            panel.AddSeparator();

            // Group-by-group dropdown (keeps ribbon compact)
            var groupMenu = new PulldownButtonData("AP_Groups", "그룹별 빌드\n(By Group)");
            var groupBtn = panel.AddItem(groupMenu) as PulldownButton;
            if (groupBtn != null)
            {
                groupBtn.AddPushButton(Btn("AP_Site", "대지분석 (Site)", asm, typeof(BuildSiteCommand), "대지경계·이격선·방위표를 빌드합니다."));
                groupBtn.AddPushButton(Btn("AP_Mass", "매스스터디 (Mass)", asm, typeof(BuildMassCommand), "층별 매스와 기준 레벨(AP 1F…)을 빌드합니다."));
                groupBtn.AddPushButton(Btn("AP_Zoning", "조닝 (Zoning)", asm, typeof(BuildZoningCommand), "영역(Z1~Z5) 볼륨을 빌드합니다."));
                groupBtn.AddPushButton(Btn("AP_Program", "스페이스 프로그램 (Program)", asm, typeof(BuildProgramCommand), "실별 면적 블록을 빌드합니다."));
                groupBtn.AddPushButton(Btn("AP_Plan", "단선 평면 (Plan)", asm, typeof(BuildPlanCommand), "단선 평면 경계와 실명을 빌드합니다."));
                groupBtn.AddPushButton(Btn("AP_Study", "스케치 스터디 (Study)", asm, typeof(BuildStudyCommand), "스케치/사진 벡터화 선·매스를 빌드합니다."));
            }

            panel.AddSeparator();
            _liveLinkButton = panel.AddItem(Btn("AP_Live", "라이브 링크\nOFF", asm, typeof(ToggleLiveLinkCommand),
                "켜두면 ArchPlan Studio에서 [Revit에 보내기] 시 자동 반영됩니다.")) as PushButton;
            panel.AddItem(Btn("AP_Send", "선택 보내기\n(Send)", asm, typeof(SendSelectionCommand),
                "선택한 Revit 매스/곡선을 ArchPlan Studio 디자인 스터디로 보냅니다."));
            panel.AddSeparator();
            panel.AddItem(Btn("AP_LoadFile", "파일 열기\n(Offline)", asm, typeof(LoadFileCommand),
                "오프라인 scene.json(%APPDATA%\\ArchPlan\\bridge\\scene.json)에서 빌드합니다."));
            panel.AddItem(Btn("AP_Clear", "요소 지우기\n(Clear)", asm, typeof(ClearAllCommand),
                "ArchPlan이 생성한 DirectShape/레벨 요소만 삭제합니다."));

            return Result.Succeeded;
        }

        public Result OnShutdown(UIControlledApplication app)
        {
            if (LiveLink != null) LiveLink.Shutdown();
            return Result.Succeeded;
        }

        public static void UpdateLiveLinkLabel(bool on)
        {
            if (_liveLinkButton != null)
                _liveLinkButton.ItemText = on ? "라이브 링크\nON" : "라이브 링크\nOFF";
        }

        private static PushButtonData Btn(string name, string text, string asm, Type cmdType, string tip)
        {
            return new PushButtonData(name, text, asm, cmdType.FullName) { ToolTip = tip };
        }
    }
}
