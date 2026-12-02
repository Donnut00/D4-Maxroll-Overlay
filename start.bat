@echo off
cd /d "%~dp0"
if exist "dist\D4MaxrollOverlay-win32-x64\D4MaxrollOverlay.exe" (
  start "" "dist\D4MaxrollOverlay-win32-x64\D4MaxrollOverlay.exe" %*
) else (
  start "" /b cmd /c npx electron . %*
)
