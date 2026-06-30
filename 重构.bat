@echo off
cd /d "D:\Desktop\智慧工地项目管理小工具"
call npm run build
npx electron .
pause
