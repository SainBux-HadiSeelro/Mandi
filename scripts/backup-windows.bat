@echo off
rem Full database backup for Windows (pg_dump custom format), keeps 30 days.
rem Restorable: pg_restore --no-owner -d postgres://.../mandi_restore mandi-YYYYMMDD-HHMM.dump
rem Schedule nightly: schtasks /create /tn "Mandi Backup" /sc daily /st 23:30 /tr "\"%~f0\""
rem Copy the backups folder off this PC (USB, Google Drive) so a dead PC does not lose the data.
setlocal
cd /d "%~dp0.."
for /f "usebackq eol=# tokens=1,* delims==" %%a in (".env") do if /i "%%a"=="DATABASE_URL" set "DATABASE_URL=%%b"
if not defined DATABASE_URL (echo DATABASE_URL not found in .env & exit /b 1)
if not defined BACKUP_DIR set "BACKUP_DIR=%CD%\backups"
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"
where pg_dump >nul 2>&1 || for /d %%p in ("%ProgramFiles%\PostgreSQL\*") do set "PATH=%%p\bin;%PATH%"
for /f %%d in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmm"') do set "STAMP=%%d"
pg_dump --format=custom --no-owner --file="%BACKUP_DIR%\mandi-%STAMP%.dump" "%DATABASE_URL%" || exit /b 1
forfiles /p "%BACKUP_DIR%" /m mandi-*.dump /d -30 /c "cmd /c del @path" >nul 2>&1
echo backup written: %BACKUP_DIR%\mandi-%STAMP%.dump
