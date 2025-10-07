@echo off
echo ================================
echo  Sistema ESP32 - Instalacion
echo ================================
echo.

REM Verificar si Node.js esta instalado
node --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Node.js no encontrado. Por favor instalar desde: https://nodejs.org/
    pause
    exit /b 1
)

REM Verificar si PostgreSQL esta instalado
psql --version >nul 2>&1
if errorlevel 1 (
    echo ❌ PostgreSQL no encontrado. Por favor instalar desde: https://postgresql.org/
    pause
    exit /b 1
)

echo ✅ Node.js encontrado
echo ✅ PostgreSQL encontrado
echo.

REM Instalar dependencias del servidor
echo 📦 Instalando dependencias del servidor...
cd server
call npm install
if errorlevel 1 (
    echo ❌ Error instalando dependencias
    pause
    exit /b 1
)

echo ✅ Dependencias instaladas correctamente
echo.

REM Copiar archivo de configuracion
if not exist .env (
    echo 📋 Creando archivo de configuracion...
    copy .env.example .env
    echo.
    echo ⚠️  IMPORTANTE: Editar el archivo server\.env con tus credenciales
    echo    - DB_PASSWORD: tu password de PostgreSQL
    echo    - API_KEY: una clave segura de tu eleccion
    echo.
)

echo 🎉 Instalacion completada!
echo.
echo 📝 Proximos pasos:
echo    1. Editar server\.env con tus credenciales
echo    2. Crear la base de datos: npm run setup
echo    3. Iniciar servidor: npm start
echo    4. Configurar ESP32 con tu IP local
echo.
pause