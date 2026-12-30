@echo off
rem Opens Add a Fighter. A fighter file or folder dropped on this icon is added right away.
powershell -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0tools\add-fighter.ps1" "%~1"
