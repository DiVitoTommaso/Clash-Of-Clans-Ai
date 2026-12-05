@echo off
rem Opens the isometric map: load a screenshot and the village is reconstructed
cd /d "%~dp0"
python -E ml\serve.py --open --map
pause
