@echo off
rem serve.cmd - runs the 4XS IPTV server in the background (started by the Startup shortcut that Install.cmd makes).
rem Restarts it if it stops, like the Mac's KeepAlive. Log: runtime\server.log
cd /d "%~dp0"
set "PATH=%~dp0runtime\bin;%PATH%"
:loop
node server.js >> "runtime\server.log" 2>&1
timeout /t 20 /nobreak >nul
goto loop
