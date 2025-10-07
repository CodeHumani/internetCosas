# 🚀 Sistema de Monitoreo ESP32 con PostgreSQL

Sistema completo para monitorear sensores ESP32 con almacenamiento en base de datos PostgreSQL y dashboard web en tiempo real.

## 📋 Características

- **Auto-detección de sensores**: Los sensores ESP32 se registran automáticamente
- **Base de datos PostgreSQL**: Almacenamiento robusto de datos históricos
- **Dashboard web interactivo**: Visualización en tiempo real con gráficos
- **API REST completa**: Endpoints para integración y consultas
- **Estadísticas automáticas**: Resúmenes diarios y tendencias

## 🛠️ Componentes del Sistema

### Hardware
- **ESP32** con sensores ultrasónicos HC-SR04 
- **Sensor DHT11** para temperatura y humedad
- **LEDs** indicadores de detección

### Software
- **Arduino IDE** para programar el ESP32
- **Node.js/Express** servidor backend
- **PostgreSQL** base de datos
- **HTML/CSS/JavaScript** dashboard web

## ⚡ Instalación Rápida

### 1. Prerequisitos

```powershell
# Instalar Node.js (versión 16+)
# Descargar de: https://nodejs.org/

# Instalar PostgreSQL (versión 12+)
# Descargar de: https://www.postgresql.org/download/

# Verificar instalaciones
node --version
npm --version
psql --version
```

### 2. Configurar Base de Datos

```powershell
# Conectar a PostgreSQL como administrador
psql -U postgres

# Ejecutar el script de inicialización
\i C:/ruta/completa/database/init-db.sql

# O crear manualmente la base de datos
CREATE DATABASE esp32_sensors;
```

### 3. Configurar Servidor

```powershell
# Navegar al directorio del servidor
cd server

# Instalar dependencias
npm install

# Copiar archivo de configuración
copy .env.example .env

# Editar .env con tus credenciales
notepad .env
```

**Configuración del archivo `.env`:**
```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=esp32_sensors
DB_USER=postgres
DB_PASSWORD=tu_password_postgresql
PORT=3000
API_KEY=tu_clave_super_secreta
LOG_LEVEL=info
```

### 4. Iniciar Servidor

```powershell
# Ejecutar configuración inicial de DB (opcional)
npm run setup

# Iniciar servidor
npm start

# O para desarrollo (con auto-restart)
npm run dev
```

El servidor estará disponible en:
- **Dashboard**: http://localhost:3000
- **API**: http://localhost:3000/api/

### 5. Configurar ESP32

1. **Abrir Arduino IDE** y cargar `sensor.ino`

2. **Configurar credenciales WiFi:**
```cpp
const char* ssid = "Tu_Red_WiFi";
const char* password = "Tu_Password_WiFi";
```

3. **Configurar servidor (cambiar IP por la de tu PC):**
```cpp
const char* serverURL = "http://192.168.1.XXX:3000/api/sensor/data";
const char* apiKey = "tu_clave_super_secreta";
```

4. **Encontrar tu IP local:**
```powershell
ipconfig
# Buscar "Dirección IPv4" de tu adaptador de red
```

5. **Subir código al ESP32** y abrir Monitor Serie

## 📊 Uso del Dashboard

### Funcionalidades Principales

1. **Vista General**
   - Sensores activos detectados
   - Detecciones del día
   - Temperatura y humedad promedio

2. **Monitoreo en Tiempo Real**
   - Estado de cada sensor
   - Gráficos de temperatura/humedad
   - Actividad reciente

3. **Historial y Estadísticas**
   - Filtros por sensor y tiempo
   - Datos históricos detallados
   - Estadísticas de rendimiento

### Navegación
- **Dashboard principal**: http://localhost:3000
- **Estado del servidor**: http://localhost:3000/api/status
- **Lista de sensores**: http://localhost:3000/api/sensors

## 🔧 API Endpoints

### Recepción de Datos
```
POST /api/sensor/data
Headers: X-API-Key: tu_api_key
Content-Type: application/json
```

### Consultas
```
GET /api/sensors              # Lista todos los sensores
GET /api/sensors/recent       # Datos recientes
GET /api/sensors/:id/history  # Historial específico
GET /api/stats/summary        # Resumen estadístico
GET /api/stats/daily         # Estadísticas diarias
```

## 🏗️ Estructura del Proyecto

```
sw2/
├── sensor.ino                 # Código Arduino ESP32
├── CONFIGURACION_ESP32.txt    # Guía de configuración
├── server/                    # Servidor Node.js
│   ├── package.json
│   ├── server.js             # Servidor principal
│   ├── setup-db.js           # Script configuración DB
│   ├── .env.example          # Plantilla configuración
│   └── logs/                 # Archivos de log
├── web/                      # Frontend web
│   ├── index.html            # Dashboard principal
│   ├── styles.css            # Estilos CSS
│   └── dashboard.js          # Lógica JavaScript
├── database/                 # Base de datos
│   └── init-db.sql           # Script inicialización
└── README.md                 # Esta documentación
```

## 🔍 Monitoreo y Logs

### Logs del Servidor
```powershell
# Ver logs en tiempo real
Get-Content server/logs/combined.log -Wait

# Ver solo errores
Get-Content server/logs/error.log -Wait
```

### Monitor Serie ESP32
- Abrir Arduino IDE → Tools → Serial Monitor
- Configurar velocidad: 115200 baud
- Ver mensajes de conexión y envío de datos

## 🚨 Solución de Problemas

### ESP32 no se conecta al WiFi
1. Verificar credenciales WiFi
2. Comprobar alcance de señal
3. Revisar configuración del router (WPA2)

### ESP32 no envía datos al servidor
1. Verificar IP del servidor
2. Comprobar que el servidor esté corriendo
3. Revisar API Key
4. Verificar firewall/antivirus

### Error de base de datos
1. Verificar credenciales PostgreSQL
2. Comprobar que la base de datos existe
3. Ejecutar script de inicialización

### Dashboard no carga datos
1. Verificar que el servidor esté corriendo
2. Abrir herramientas de desarrollador del navegador
3. Revisar la consola por errores JavaScript

## 📱 Acceso Remoto

Para acceder desde otros dispositivos en la red:

1. **Encontrar IP del servidor:**
```powershell
ipconfig
```

2. **Configurar firewall Windows:**
- Permitir puerto 3000 en Windows Defender
- O temporalmente: `netsh advfirewall set allprofiles state off`

3. **Acceder desde otro dispositivo:**
```
http://IP_DEL_SERVIDOR:3000
```

## 🔒 Seguridad

### Recomendaciones de Producción
- Cambiar API Key por una clave fuerte
- Configurar usuario específico para PostgreSQL
- Usar HTTPS en producción
- Configurar rate limiting
- Implementar autenticación web

### Backup de Datos
```powershell
# Backup de base de datos
pg_dump -U postgres -h localhost esp32_sensors > backup_esp32.sql

# Restaurar backup
psql -U postgres -h localhost esp32_sensors < backup_esp32.sql
```

## 🆘 Soporte

### Logs Útiles
- **Servidor**: `server/logs/combined.log`
- **ESP32**: Monitor Serie Arduino IDE
- **Browser**: Consola de desarrollador (F12)

### Comandos de Diagnóstico
```powershell
# Verificar servidor corriendo
netstat -ano | findstr :3000

# Test API
curl http://localhost:3000/api/status

# Verificar base de datos
psql -U postgres -c "\l"
```

## 📈 Próximas Funcionalidades

- [ ] Alertas por email/SMS
- [ ] Aplicación móvil
- [ ] Integración con Google Sheets
- [ ] Modo de calibración automática
- [ ] Soporte para múltiples ESP32
- [ ] Dashboard personalizable

---

## 🤝 Contribuir

¿Encontraste un bug? ¿Tienes una idea de mejora?

1. Crear un issue describiendo el problema/mejora
2. Fork del proyecto
3. Crear rama para la funcionalidad
4. Commit y push de cambios
5. Crear Pull Request

---

**¡Disfruta monitoreando tus sensores ESP32! 🎉**