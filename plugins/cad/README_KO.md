# ArchPlan Bridge — AutoCAD · ZWCAD · BricsCAD 플러그인

## 설치
1. **ArchPlan Studio** → **3D 연동 / 플러그인 설치**에서 **CAD 설치**를 누릅니다.
2. **AutoCAD (2013+, LT 2024+ 포함)**: `%APPDATA%\Autodesk\ApplicationPlugins\ArchPlanBridge.bundle`에 자동 설치되므로 AutoCAD 재시작 시 자동 로드됩니다.
3. **ZWCAD / BricsCAD**: 명령창에 `APPLOAD` 입력 → **시작하기 세트(Startup Suite)**에 `%APPDATA%\ArchPlan\plugins\cad\archplan_bridge.lsp`를 추가하세요.

## 명령어
| 명령어 | 기능 |
|---|---|
| `APCONNECT` | ArchPlan Studio 연결 상태 및 도면 단위 확인 (`INSUNITS`: mm/cm/m 자동 감지) |
| `APBUILD` | 전체 씬 빌드 (대지·매스 3D솔리드·조닝·스페이스프로그램·평면·스케치) |
| `APSITE`, `APMASS`, `APZONE`, `APPROG`, `APPLAN`, `APSTUDY` | 그룹별 선택 빌드 |
| `APLIVE` | 라이브 링크 ON/OFF (CAD 특성상 백그라운드 타이머 대신 명령 종료 시 자동 동기화) |
| `APSYNC` | ArchPlan에서 보낸 명령 즉시 반영 |
| `APSEND` | 도면에서 선택한 폴리선·선·3DFACE를 ArchPlan 디자인 스터디로 역전송 |
| `APCLEAR` | `AP_*` 레이어의 ArchPlan 요소만 정리 |
| `APHELP` | 명령어 도움말 |
