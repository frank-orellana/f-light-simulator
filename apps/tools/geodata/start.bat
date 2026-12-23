@echo off
cd /d %~dp0
rem pnpm dev's restarts (src/dev.ts), not node --watch: on Windows a file only read restarts that.
node src\dev.ts --open
pause
