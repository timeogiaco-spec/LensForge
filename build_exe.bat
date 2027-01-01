@echo off
rem Lance l'outil de construction graphique (barre de progression, sans fenetre de commandes).
cd /d "%~dp0"
where pyw >nul 2>nul && (start "" pyw -3 "%~dp0Construire.pyw" & exit /b)
where pythonw >nul 2>nul && (start "" pythonw "%~dp0Construire.pyw" & exit /b)
echo.
echo  Python est introuvable. Installe-le depuis https://www.python.org/downloads/
echo  (coche "Add python.exe to PATH" au debut de l'installation), puis relance.
echo.
pause
