$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Dist = Join-Path $Root "plugins\dist"
if (Test-Path $Dist) { Remove-Item -Recurse -Force $Dist }
New-Item -ItemType Directory -Force -Path $Dist | Out-Null

# 1. SketchUp plugin (.rb + folder + .rbz archive)
$SuSrc = Join-Path $Root "plugins\sketchup"
$SuDst = Join-Path $Dist "sketchup"
New-Item -ItemType Directory -Force -Path (Join-Path $SuDst "archplan_bridge") | Out-Null
Copy-Item -Force (Join-Path $SuSrc "archplan_bridge.rb") $SuDst
Copy-Item -Force (Join-Path $SuSrc "archplan_bridge\*.rb") (Join-Path $SuDst "archplan_bridge")
$RbzZip = Join-Path $Dist "ArchPlanBridge_SketchUp.zip"
$RbzOut = Join-Path $Dist "ArchPlanBridge_SketchUp.rbz"
Compress-Archive -Force -Path (Join-Path $SuDst "archplan_bridge.rb"), (Join-Path $SuDst "archplan_bridge") -DestinationPath $RbzZip
Move-Item -Force $RbzZip $RbzOut
Write-Host "Built SketchUp plugin & .rbz"

# 2. CAD plugin (AutoCAD bundle + ZWCAD/BricsCAD LISP)
$CadSrc = Join-Path $Root "plugins\cad"
$CadDst = Join-Path $Dist "cad"
New-Item -ItemType Directory -Force -Path (Join-Path $CadDst "ArchPlanBridge.bundle\Contents") | Out-Null
Copy-Item -Force (Join-Path $CadSrc "archplan_bridge.lsp") $CadDst
Copy-Item -Force (Join-Path $CadSrc "ArchPlanBridge.bundle\PackageContents.xml") (Join-Path $CadDst "ArchPlanBridge.bundle")
Copy-Item -Force (Join-Path $CadSrc "archplan_bridge.lsp") (Join-Path $CadDst "ArchPlanBridge.bundle\Contents\archplan_bridge.lsp")
Write-Host "Staged CAD LISP & AutoCAD bundle"

# 3. Revit add-ins (2022–2026)
& (Join-Path $Root "plugins\revit\build.ps1")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. Guides & protocol doc
Copy-Item -Force (Join-Path $Root "plugins\BRIDGE_PROTOCOL.md") (Join-Path $Dist "BRIDGE_PROTOCOL.md")
Copy-Item -Force (Join-Path $SuSrc "README_KO.md") (Join-Path $Dist "README_SketchUp_KO.md")
Copy-Item -Force (Join-Path $CadSrc "README_KO.md") (Join-Path $Dist "README_CAD_KO.md")
Copy-Item -Force (Join-Path $Root "plugins\revit\README_KO.md") (Join-Path $Dist "README_Revit_KO.md")

Write-Host "All plugins staged in $Dist"
