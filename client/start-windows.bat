@echo off
rem Starts orbit on Windows. The first run downloads the parts it needs.
setlocal
title orbit
pushd "%~dp0"
if errorlevel 1 goto no_folder

where node >nul 2>nul
if errorlevel 1 goto no_node
rem Node 20 or newer (youtubei.js needs it). Electron 39 cannot install on Node 24.16 and 24.17.
node -e "const [a, b] = process.versions.node.split('.').map(Number); process.exit(a < 20 ? 1 : a === 24 && (b === 16 || b === 17) ? 2 : 0)"
if errorlevel 1 goto wrong_node

if not exist "node_modules\.package-lock.json" goto install
if not exist "node_modules\electron\path.txt" goto install
if not exist "node_modules\electron\dist\electron.exe" goto install
goto run

:install
echo Eerste keer: onderdelen downloaden. Dit kan een paar minuten duren.
call npm install --no-audit --no-fund
if errorlevel 1 goto install_failed
rem Newer npm versions may skip Electron's own download step, so run it here.
node "node_modules\electron\install.js"
if errorlevel 1 goto install_failed
rem That step can stop halfway without reporting an error.
if not exist "node_modules\electron\path.txt" goto install_failed
if not exist "node_modules\electron\dist\electron.exe" goto install_failed

:run
echo orbit start. Laat dit venster open staan.
node "node_modules\electron\cli.js" .
if errorlevel 1 goto crashed
popd
exit /b 0

:no_folder
echo Deze map kan niet geopend worden. Zet de map orbit op de pc zelf en probeer opnieuw.
goto failed

:no_node
echo Node.js is niet gevonden.
echo Installeer Node.js 24 LTS via https://nodejs.org en start dit bestand opnieuw.
goto failed

:wrong_node
echo Deze versie van Node.js werkt niet met orbit:
node -v
echo Installeer de nieuwste Node.js 24 LTS via https://nodejs.org en start dit bestand opnieuw.
goto failed

:install_failed
echo.
echo Het downloaden of installeren is niet gelukt.
echo Controleer de internetverbinding en probeer opnieuw.
echo Lukt het dan nog niet, installeer dan de nieuwste Node.js 24 LTS.
goto failed

:crashed
echo.
echo orbit is gestopt met een fout. De melding staat hierboven.
goto failed

:failed
popd
pause
exit /b 1
