@echo off
rem 윈도우에서 사무실 켜기 (로컬에서 추가한 파일). 더블클릭해도 된다.
rem npm start는 윈도우에서 claude.exe를 못 찾아서, 경로를 직접 알려 주고 켠다.
chcp 65001 >nul
set "CLAUDE_BIN=%USERPROFILE%\.local\bin\claude.exe"
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "%~dp0"
call npx vite build --logLevel warn
node server/index.ts --open
