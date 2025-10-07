@echo off
echo ===============================
echo  Sistema ESP32 - Inicio Rapido
echo ===============================
echo.

REM Verificar si el archivo .env existe
if not exist server\.env (
    echo ❌ Archivo .env no encontrado
    echo    Ejecutar install.bat primero
    pause
    exit /b 1
)

echo 🔧 Configurando base de datos...
cd server
call npm run setup
if errorlevel 1 (
    echo ❌ Error configurando base de datos
    echo    Verificar credenciales en .env
    pause
    exit /b 1
)

echo.
echo 🚀 Iniciando servidor...
echo.
echo 📊 Dashboard: http://localhost:3000
echo 🔧 API: http://localhost:3000/api/
echo.
echo ⚠️  Configurar ESP32 con tu IP local antes de subir el codigo
echo.

call npm start