@echo off
title KI Ultimate installer
rem Builds the game data from your own MAME copies of Killer Instinct and Killer Instinct 2, then offers a desktop shortcut.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
echo.
pause
