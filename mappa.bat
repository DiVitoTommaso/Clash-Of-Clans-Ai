@echo off
rem Apre la mappa isometrica: carichi uno screenshot e viene ricostruito il villaggio
cd /d "%~dp0"
python -E ml\serve.py --open --mappa
pause
