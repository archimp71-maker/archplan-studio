# ArchPlan Bridge — Revit 애드인 (2022~2026)

## 자동 설치 (권장)
1. **ArchPlan Studio**를 실행합니다.
2. **3단계 디자인 보드 → 3D 연동** 또는 **4단계 출력·자료실 → 플러그인 설치**에서 **Revit 설치**를 클릭합니다.
3. Revit을 다시 시작합니다. 처음 실행 시 보안 알림이 뜨면 **항상 로드(Always Load)**를 누르세요.

## 수동 설치
1. 사용 중인 Revit 연도 폴더(`2022`~`2026`)의 `ArchPlanBridge.dll`을
   `%APPDATA%\ArchPlan\plugins\revit\<연도>\ArchPlanBridge.dll`에 복사합니다.
2. `ArchPlanBridge.addin.template`을 `%APPDATA%\Autodesk\Revit\Addins\<연도>\ArchPlanBridge.addin`으로 복사하고 `{{ASSEMBLY_PATH}}`를 위 DLL의 전체 경로로 바꿉니다.

## 리본 메뉴 (`ArchPlan` 탭 → `3D 연동`)
- **연결 확인**: ArchPlan Studio 로컬 브리지(`127.0.0.1:47800~47809`) 연결 확인
- **전체 빌드 / 그룹별 빌드**: 대지분석·매스(레벨 자동 생성)·조닝·스페이스 프로그램·단선 평면·스케치 스터디를 `DirectShape`로 생성
- **라이브 링크 ON/OFF**: 켜두면 ArchPlan에서 **[Revit에 보내기]**를 누를 때 2초 내 자동 반영
- **선택 보내기**: Revit에서 선택한 매스·선형을 ArchPlan 디자인 스터디로 역전송
- **파일 열기(Offline)**: ArchPlan이 꺼져 있어도 `%APPDATA%\ArchPlan\bridge\scene.json`에서 직접 빌드
- **요소 지우기**: ArchPlan이 만든 요소만 정리 (사용자 모델 유지)
