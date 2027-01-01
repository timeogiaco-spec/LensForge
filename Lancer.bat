@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Lumix Studio
py -3 --version >nul 2>&1
if %errorlevel%==0 (
  py -3 lumix_studio.py %*
  goto fin
)
python --version >nul 2>&1
if %errorlevel%==0 (
  python lumix_studio.py %*
  goto fin
)
echo.
echo  Python nest pas installe sur ce PC.
echo  1. Va sur https://www.python.org/downloads/ et installe la derniere version.
echo  2. Pendant linstallation, coche "Add python.exe to PATH".
echo  3. Relance ce fichier.
echo.
:fin
pause
