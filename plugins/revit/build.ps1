param(
  [string[]]$Years = @("2022", "2023", "2024", "2025", "2026")
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Dist = Join-Path (Split-Path -Parent $Root) "dist\revit"
New-Item -ItemType Directory -Force -Path $Dist | Out-Null
Copy-Item -Force (Join-Path $Root "ArchPlanBridge.addin.template") (Join-Path $Dist "ArchPlanBridge.addin.template")

foreach ($y in $Years) {
  Write-Host "=== Building Revit $y ==="
  dotnet build (Join-Path $Root "src\ArchPlanBridge.csproj") -c Release -p:RevitVersion=$y --nologo
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $OutDir = Join-Path $Dist $y
  New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
  $Dll = Join-Path $Root ".build\bin\ArchPlanBridge\$y\Release\ArchPlanBridge.dll"
  Copy-Item -Force $Dll (Join-Path $OutDir "ArchPlanBridge.dll")
}
Write-Host "Done. Outputs in $Dist"
