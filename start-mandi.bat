@echo off
rem Starts the Mandi app on this computer and opens the login page.
cd /d "%~dp0"
start "Mandi" /min cmd /k npm run start -- -p 3000
timeout /t 6 /nobreak >nul
start "" http://localhost:3000/login
