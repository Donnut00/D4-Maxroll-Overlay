@echo off
cd /d "%~dp0"
setlocal
set "installed=%LOCALAPPDATA%\Programs\d4-maxroll-overlay\D4MaxrollOverlay.exe"
if exist "%installed%" (
  start "" "%installed%" %*
  exit /b
)
set "packaged=dist\win-unpacked\D4MaxrollOverlay.exe"
if exist "%packaged%" (
  powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $exe=Get-Item -LiteralPath $env:packaged; $newer=Get-ChildItem -LiteralPath src -Recurse -File | Where-Object { $_.LastWriteTimeUtc -gt $exe.LastWriteTimeUtc } | Select-Object -First 1; if ($newer) { exit 1 }; exit 0"
  if not errorlevel 1 (
    start "" "%packaged%" %*
    exit /b
  )
)
if exist "node_modules\electron\dist\electron.exe" (
  start "" "node_modules\electron\dist\electron.exe" . %*
) else (
  start "" /b cmd /c npx electron . %*
)
