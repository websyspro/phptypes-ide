@echo off
rem Abre a IDE sem deixar uma janela de terminal.
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
