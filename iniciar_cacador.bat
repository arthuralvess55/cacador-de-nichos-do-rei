@echo off
cd /d "%~dp0"

if exist "venv\Scripts\activate.bat" (
    call "venv\Scripts\activate.bat"
) else if exist ".venv\Scripts\activate.bat" (
    call ".venv\Scripts\activate.bat"
)

start "Servidor - Caçador de Nichos do Rei" /min cmd /k "python api/index.py"
timeout /t 2 /nobreak >nul
start http://127.0.0.1:5000
