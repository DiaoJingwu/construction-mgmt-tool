@echo off
chcp 65001 >nul
cd /d "%~dp0"
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
call npm run build
if errorlevel 1 (
  echo [错误] 构建失败
  pause
  exit /b 1
)
start "" "node_modules\electron\dist\electron.exe" "."
exit /b 0
