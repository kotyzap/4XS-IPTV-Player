@echo off
rem Install.cmd - one-time setup for 4XS IPTV on Windows 10/11. Double-click it once (after "Extract All").
rem Copies the TV to %LOCALAPPDATA%\4XS IPTV, downloads Node.js and ffmpeg there once (no admin rights),
rem puts a "4XS IPTV" shortcut on the Desktop and can start the TV automatically when you sign in.
rem Everything plays on this PC, straight from the TV stations - no Cloudflare, no accounts.
setlocal
cd /d "%~dp0"
set "SRC=%CD%"
set "DIR=%LOCALAPPDATA%\4XS IPTV"
set "PORT=8765"

echo.
echo   4XS IPTV - installing
echo   -------------------------------------
if not exist "%SRC%\server.js" (
  echo   Please "Extract All" the zip first, then double-click Install.cmd in the extracted folder.
  pause & exit /b 1
)
where curl >nul 2>&1 || (echo   This needs Windows 10 ^(version 1803^) or newer. & pause & exit /b 1)

if not exist "%DIR%\runtime\bin" mkdir "%DIR%\runtime\bin"
if /i not "%SRC%"=="%DIR%" for %%f in (index.html server.js csfd-bookmark.html channels.js channels.example.js config.example.json StartTV.cmd serve.cmd README.md LICENSE) do (
  if exist "%SRC%\%%f" copy /y "%SRC%\%%f" "%DIR%\" >nul
)
cd /d "%DIR%"
rem files from a downloaded zip carry a "came from the internet" mark - remove it so Windows doesn't ask again every start
powershell -NoProfile -Command "Get-ChildItem -LiteralPath '%DIR%' -Recurse -File | Unblock-File" >nul 2>&1

if not exist "runtime\bin\node.exe" (
  set "F="
  for /f "tokens=2" %%a in ('curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt ^| findstr /r /c:"node-v[0-9.]*-win-x64\.zip"') do set "F=%%a"
  call :node
)
if not exist "runtime\bin\node.exe" (echo   Node.js download failed - check the internet connection and run Install.cmd again. & pause & exit /b 1)

if not exist "runtime\bin\ffmpeg.exe" (
  echo   Downloading ffmpeg ^(for the HEVC channels and recordings, about 100 MB^)
  curl -fL --progress-bar -o "runtime\ffmpeg.zip" https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip
  if exist "runtime\tmp" rd /s /q "runtime\tmp"
  mkdir "runtime\tmp"
  tar -xf "runtime\ffmpeg.zip" -C "runtime\tmp"
  for /r "runtime\tmp" %%x in (ffmpeg*.exe) do copy /y "%%x" "runtime\bin\" >nul
  rd /s /q "runtime\tmp" & del /q "runtime\ffmpeg.zip"
)
if not exist "runtime\bin\ffmpeg.exe" echo   ffmpeg download failed - the TV works, but HEVC channels stay black. Run Install.cmd again later.

echo   OK  Installed in %DIR% ^(you can delete the downloaded folder^)
for /f "delims=" %%v in ('runtime\bin\node.exe --version') do echo   OK  Node.js %%v

rem Desktop shortcut that opens the TV in the browser (Desktop may live in OneDrive)
for /f "delims=" %%d in ('powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"') do set "DESK=%%d"
> "%DESK%\4XS IPTV.url" (echo [InternetShortcut]& echo URL=http://localhost:%PORT%/)
echo   OK  "4XS IPTV" shortcut on your Desktop

rem Auto-start: a shortcut in the Startup folder runs serve.cmd without a window (conhost --headless)
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\4XS IPTV.lnk"
echo.
choice /c YN /m "  Start the TV automatically when you sign in to Windows"
if errorlevel 2 (
  del /q "%LNK%" 2>nul
  echo   OK  Fine - double-click StartTV.cmd in %DIR% whenever you want to watch.
  echo.
  echo   Done.
  call "%DIR%\StartTV.cmd"
  exit /b
)
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%LNK%'); $s.TargetPath=\"$env:SystemRoot\System32\conhost.exe\"; $s.Arguments='--headless cmd.exe /c \"%DIR%\serve.cmd\"'; $s.WorkingDirectory='%DIR%'; $s.WindowStyle=7; $s.Save()"
curl -s -o nul --max-time 2 http://127.0.0.1:%PORT%/ || start "" "%LNK%"
echo   OK  The TV now starts by itself - just open the 4XS IPTV shortcut.
echo.
echo   Done.
timeout /t 4 >nul
start "" http://localhost:%PORT%/
exit /b

:node
echo   Downloading Node.js (%F%)
curl -fL --progress-bar -o "runtime\node.zip" "https://nodejs.org/dist/latest-v22.x/%F%"
if exist "runtime\tmp" rd /s /q "runtime\tmp"
mkdir "runtime\tmp"
tar -xf "runtime\node.zip" -C "runtime\tmp"
for /r "runtime\tmp" %%x in (node*.exe) do copy /y "%%x" "runtime\bin\" >nul
rd /s /q "runtime\tmp" & del /q "runtime\node.zip"
exit /b
