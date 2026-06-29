@echo off
cd /d "D:\Desktop\智慧工地项目管理小工具"
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
call npm run build
npx electron .
pause
