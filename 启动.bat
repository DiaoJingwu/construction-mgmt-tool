@echo off
chcp 65001 >nul
cd /d "%~dp0"
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
if not exist "node_modules\electron\dist\electron.exe" (
  echo [提示] 未检测到依赖，正在安装（首次约 1-3 分钟）...
  call npm install --no-audit --no-fund
  if not exist "node_modules\electron\dist\electron.exe" (
    echo [错误] 依赖安装失败，请检查网络或代理设置
    pause
    exit /b 1
  )
)
if not exist "dist\main\main.js" (
  echo [提示] 未检测到构建产物，正在构建...
  call npm run build
)
start "" "node_modules\electron\dist\electron.exe" "."
exit /b 0
