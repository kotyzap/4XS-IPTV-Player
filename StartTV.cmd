@echo off
rem StartTV.cmd - double-click to launch 4XS IPTV on Windows (keeps this window open while the TV runs)
setlocal
cd /d "%~dp0"
rem Started from the downloaded folder after installing -> run the installed copy
if not exist "runtime\bin\node.exe" if exist "%LOCALAPPDATA%\4XS IPTV\runtime\bin\node.exe" cd /d "%LOCALAPPDATA%\4XS IPTV"
rem Node.js / ffmpeg downloaded by Install.cmd live in runtime\bin
set "PATH=%CD%\runtime\bin;%PATH%"
set "PORT=8765"

echo.
echo   4XS IPTV
echo   -------------------------------------
where node >nul 2>&1 || (
  echo.
  echo   Node.js not found - double-click Install.cmd first.
  echo.
  pause & exit /b 1
)
for /f "delims=" %%v in ('node --version') do echo   Node %%v found

curl -s -o nul --max-time 2 http://127.0.0.1:%PORT%/ && (
  echo.
  echo   The TV is already running - opening http://localhost:%PORT%
  start "" http://localhost:%PORT%/
  timeout /t 3 >nul
  exit /b 0
)

echo.
echo   Starting server on http://localhost:%PORT% ...  ^(close this window to stop the TV^)
echo   -------------------------------------
echo.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep 2; Start-Process 'http://localhost:%PORT%/'"
node server.js
echo.
echo   Server stopped.
pause
