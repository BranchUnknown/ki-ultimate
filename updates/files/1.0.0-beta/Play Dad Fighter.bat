@echo off
rem Dad Fighter on its own: playable while KI Ultimate Setup is still building the game data (it needs none of it).
rem Starts the local web server and opens Dad Fighter in your browser. Close the window to stop.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Page "index.html?dadfighter"
