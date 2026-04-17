@echo off
title Website Downloader

cd /d "%~dp0"

where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js not found. Please install from https://nodejs.org
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [INFO] First run - installing dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

start "" cmd /c "timeout /t 2 >nul && start http://localhost:3000"

echo Server starting at http://localhost:3000
echo Close this window to stop the server.
echo ----------------------------------------

call node_modules\.bin\tsx.cmd src\server.ts

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Server failed to start. Port 3000 may be in use.
)

pause
