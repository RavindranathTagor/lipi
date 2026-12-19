@echo off
setlocal
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\LIPI\tools\node-v24.24.0-win-x64\node.exe" set "PATH=%LOCALAPPDATA%\LIPI\tools\node-v24.24.0-win-x64;%PATH%"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer to start Lipi.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\vite.cmd" (
  call npm ci --ignore-scripts
  if errorlevel 1 goto failed
)
if /i "%~1"=="api" goto api
call npm run build -- --logLevel error
if errorlevel 1 goto failed
if /i "%~1"=="nemotron" goto assisted
if /i "%~1"=="kimi" goto assisted
if /i "%~1"=="inkling" goto assisted
call npm run preview -- --open --strictPort
if not errorlevel 1 exit /b 0
:failed
echo Lipi could not start. If it is already running, go to http://127.0.0.1:3021/
pause
exit /b 1
:api
call npm run build:api -- --logLevel error
if errorlevel 1 goto failed
call npm run preview:api
if errorlevel 1 pause
exit /b
:assisted
if /i "%~1"=="inkling" (
  node scripts/assisted.mjs inkling
) else if /i "%~1"=="kimi" (
  node scripts/assisted.mjs kimi
) else (
  node scripts/assisted.mjs
)
if errorlevel 1 pause
