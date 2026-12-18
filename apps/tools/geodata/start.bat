@echo off
cd /d %~dp0
node --watch --watch-preserve-output src/server.ts --dev --open
pause
