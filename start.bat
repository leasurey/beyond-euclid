@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title BEYOND EUCLID - dev server

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node 20+ first.
  pause
  exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
  echo Installing dependencies ^(npm install^) ...
  call npm.cmd install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo.
echo   BEYOND EUCLID - starting dev server
echo   URL: http://127.0.0.1:5173  ^(the browser opens automatically^)
echo   Keep this window open; press Ctrl+C to stop the server.
echo.
call npm.cmd run dev -- --open
if errorlevel 1 pause
endlocal
