@echo off
setlocal
cd /d "%~dp0..\web"
if errorlevel 1 (
  echo ERROR: Could not find the web folder.
  pause
  exit /b 1
)
echo College Platform demo portal: http://127.0.0.1:8765/
echo Keep this window open while testing the Android app.
echo.

REM Try the Windows Python launcher first.
where py >nul 2>&1
if not errorlevel 1 (
  echo Starting server with: py -3
  py -3 -m http.server 8765 --bind 127.0.0.1
  if not errorlevel 1 goto :stopped
  echo The "py" launcher was found but could not start Python. Trying "python"...
  echo.
)

REM Some installations provide "python" but not the "py" launcher.
where python >nul 2>&1
if not errorlevel 1 (
  echo Starting server with: python
  python -m http.server 8765 --bind 127.0.0.1
  if not errorlevel 1 goto :stopped
  echo The "python" command could not start the server.
  echo.
)

echo Python was not found or could not be started.
echo Install Python 3 from https://www.python.org/downloads/windows/
echo During installation, enable "Add python.exe to PATH".
echo Then close this window, reopen it, and run this file again.
pause
exit /b 1

:stopped
echo.
echo The local server has stopped.
pause
