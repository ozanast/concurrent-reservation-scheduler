@echo off
rem Kullanim:
rem   calistir.bat baslangic.json talepler.jsonl > sonuclar.jsonl
rem   calistir.bat baslangic.json talepler.jsonl --canli > gunluk.jsonl
rem   calistir.bat --arayuz
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0main.py" %*
  exit /b
)
python "%~dp0main.py" %*
