@echo off
rem Hosts an online netplay match through the KI Ultimate relay (Render). Send the guest invite link to the other player.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Page "index.html?netplay&relay=wss%%3A%%2F%%2Fki-ultimate-netplay-relay.onrender.com"
