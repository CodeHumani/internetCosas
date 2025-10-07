#!/bin/bash

echo "================================"
echo " Sistema ESP32 - Instalación"
echo "================================"
echo

# Verificar si Node.js está instalado
if ! command -v node &> /dev/null; then
    echo "❌ Node.js no encontrado. Por favor instalar desde: https://nodejs.org/"
    exit 1
fi

# Verificar si PostgreSQL está instalado
if ! command -v psql &> /dev/null; then
    echo "❌ PostgreSQL no encontrado. Por favor instalar desde: https://postgresql.org/"
    exit 1
fi

echo "✅ Node.js encontrado"
echo "✅ PostgreSQL encontrado"
echo

# Instalar dependencias del servidor
echo "📦 Instalando dependencias del servidor..."
cd server
npm install
if [ $? -ne 0 ]; then
    echo "❌ Error instalando dependencias"
    exit 1
fi

echo "✅ Dependencias instaladas correctamente"
echo

# Copiar archivo de configuración
if [ ! -f .env ]; then
    echo "📋 Creando archivo de configuración..."
    cp .env.example .env
    echo
    echo "⚠️  IMPORTANTE: Editar el archivo server/.env con tus credenciales"
    echo "   - DB_PASSWORD: tu password de PostgreSQL"
    echo "   - API_KEY: una clave segura de tu elección"
    echo
fi

echo "🎉 Instalación completada!"
echo
echo "📝 Próximos pasos:"
echo "   1. Editar server/.env con tus credenciales"
echo "   2. Crear la base de datos: npm run setup"
echo "   3. Iniciar servidor: npm start"
echo "   4. Configurar ESP32 con tu IP local"
echo