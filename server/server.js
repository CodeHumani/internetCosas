const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const winston = require('winston');
const path = require('path');
const { createServer } = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const app = express();
const server = createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});
const port = process.env.PORT || 3000;

// Configuración de logging
const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.json()
    ),
    defaultMeta: { service: 'esp32-sensor-server' },
    transports: [
        new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
        new winston.transports.File({ filename: 'logs/combined.log' }),
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.simple()
            )
        })
    ]
});

// Configuración de PostgreSQL
const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || 'esp32_sensors',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
});

// Verificar conexión a la base de datos
pool.on('connect', async (client) => {
    logger.info('Conectado a PostgreSQL');
    
    try {
        // 🕒 Configurar zona horaria automáticamente para esta sesión
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        await client.query(`SET timezone = '${timeZone}'`);
        logger.info(`🕒 Zona horaria configurada en PostgreSQL: ${timeZone}`);
    } catch (error) {
        logger.error('Error configurando zona horaria:', error);
    }
});

pool.on('error', (err) => {
    logger.error('Error en PostgreSQL:', err);
});

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, '../web')));

// Middleware de autenticación para API
const authenticateAPI = (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    if (!apiKey || apiKey !== process.env.API_KEY) {
        return res.status(401).json({ error: 'API key requerida o inválida' });
    }
    next();
};

// Middleware de logging de requests
app.use((req, res, next) => {
    logger.info(`${req.method} ${req.path} - IP: ${req.ip}`);
    next();
});

// =================== FUNCIONES AUXILIARES ===================



// Auto-registrar sensor si no existe
async function ensureSensorExists(sensorData) {
    try {
        const { sensor_id, sensor_type, location, metadata } = sensorData;
        
        // Verificar si el sensor ya existe
        const checkQuery = 'SELECT * FROM sensors WHERE sensor_id = $1';
        const checkResult = await pool.query(checkQuery, [sensor_id]);
        
        if (checkResult.rows.length === 0) {
            // Registrar nuevo sensor usando NOW() de PostgreSQL
            const insertQuery = `
                INSERT INTO sensors (
                    sensor_id, sensor_type, location, esp32_id, sensor_num,
                    baseline_distance, tolerance, first_seen, last_seen
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
                RETURNING *`;
            
            const values = [
                sensor_id,
                sensor_type,
                location,
                metadata?.esp32_id || null,
                metadata?.sensor_num || null,
                metadata?.baseline || null,
                metadata?.tolerance || null
            ];
            
            const insertResult = await pool.query(insertQuery, values);
            logger.info(`Nuevo sensor registrado: ${sensor_id}`);
            return insertResult.rows[0];
        } else {
            // Actualizar última vez visto usando NOW() de PostgreSQL
            const updateQuery = 'UPDATE sensors SET last_seen = NOW() WHERE sensor_id = $1';
            await pool.query(updateQuery, [sensor_id]);
            return checkResult.rows[0];
        }
    } catch (error) {
        logger.error('Error registrando sensor:', error);
        throw error;
    }
}

// Guardar datos del sensor
async function saveSensorData(sensorData) {
    try {
        const query = `
            INSERT INTO sensor_data (
                sensor_id, distance, temperature, humidity, unit,
                wifi_rssi, free_heap, uptime_ms, event_type, detection_count
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING *`;
        
        const values = [
            sensorData.sensor_id,
            sensorData.value || null,
            sensorData.temperature || null,
            sensorData.humidity || null,
            sensorData.unit || 'cm',
            sensorData.metadata?.wifi_rssi || null,
            sensorData.metadata?.free_heap || null,
            sensorData.metadata?.uptime_ms || null,
            sensorData.metadata?.event_type || null,
            sensorData.metadata?.count || null
        ];
        
        const result = await pool.query(query, values);
        return result.rows[0];
    } catch (error) {
        logger.error('Error guardando datos del sensor:', error);
        throw error;
    }
}

// =================== RUTAS DE LA API ===================

// Ruta principal para recibir datos del ESP32
app.post('/api/sensor/data', authenticateAPI, async (req, res) => {
    try {
        logger.info('Datos recibidos del ESP32:', JSON.stringify(req.body, null, 2));
        
        const sensorData = req.body;
        
        // Validar datos requeridos
        if (!sensorData.sensor_id) {
            return res.status(400).json({ error: 'sensor_id es requerido' });
        }
        
        // Auto-registrar sensor
        await ensureSensorExists(sensorData);
        
        // Guardar datos
        const savedData = await saveSensorData(sensorData);
        
        // 🚀 EMITIR EVENTO EN TIEMPO REAL A TODOS LOS CLIENTES CONECTADOS
        io.emit('new-sensor-data', {
            sensor_id: sensorData.sensor_id,
            data: savedData,
            original: sensorData,
            timestamp: new Date()
        });
        
        // También emitir actualización de lista de sensores
        const sensorsQuery = await pool.query(`
            SELECT s.*, 
                   COUNT(sd.id) as total_readings,
                   MAX(sd.timestamp) as last_reading,
                   MAX(sd.detection_count) as total_detections,
                   AVG(sd.temperature) as avg_temperature,
                   AVG(sd.humidity) as avg_humidity
            FROM sensors s
            LEFT JOIN sensor_data sd ON s.sensor_id = sd.sensor_id
            GROUP BY s.id, s.sensor_id, s.sensor_type, s.location, s.esp32_id, 
                     s.sensor_num, s.first_seen, s.last_seen, s.is_active, 
                     s.baseline_distance, s.tolerance
            ORDER BY s.last_seen DESC
        `);
        io.emit('sensors-update', sensorsQuery.rows);
        
        // Y datos recientes actualizados
        const recentQuery = await pool.query('SELECT * FROM recent_sensor_data ORDER BY timestamp DESC LIMIT 20');
        io.emit('recent-data-update', recentQuery.rows);
        
        logger.info(`✅ Datos guardados y emitidos en tiempo real para sensor ${sensorData.sensor_id}`);
        
        res.status(201).json({
            success: true,
            message: 'Datos recibidos y guardados correctamente',
            data: savedData,
            realtime: true
        });
        
    } catch (error) {
        logger.error('Error procesando datos del sensor:', error);
        res.status(500).json({
            success: false,
            error: 'Error interno del servidor',
            details: error.message
        });
    }
});

// Obtener lista de sensores detectados
app.get('/api/sensors', async (req, res) => {
    try {
        const query = `
            SELECT s.*, 
                   COUNT(sd.id) as total_readings,
                   MAX(sd.timestamp) as last_reading,
                   MAX(sd.detection_count) as total_detections,
                   AVG(sd.temperature) as avg_temperature,
                   AVG(sd.humidity) as avg_humidity
            FROM sensors s
            LEFT JOIN sensor_data sd ON s.sensor_id = sd.sensor_id
            GROUP BY s.id, s.sensor_id, s.sensor_type, s.location, s.esp32_id, 
                     s.sensor_num, s.first_seen, s.last_seen, s.is_active, 
                     s.baseline_distance, s.tolerance
            ORDER BY s.last_seen DESC`;
        
        const result = await pool.query(query);
        res.json({
            success: true,
            sensors: result.rows
        });
    } catch (error) {
        logger.error('Error obteniendo sensores:', error);
        res.status(500).json({ error: 'Error obteniendo sensores' });
    }
});

// Obtener datos recientes de todos los sensores
app.get('/api/sensors/recent', async (req, res) => {
    try {
        const { hours = 24, limit = 50 } = req.query;
        
        // Validar parámetros
        const hoursNum = parseInt(hours);
        const limitNum = parseInt(limit);
        
        if (isNaN(hoursNum) || hoursNum <= 0) {
            return res.status(400).json({ error: 'Parámetro hours debe ser un número positivo' });
        }
        
        // Si se especifican horas, usar consulta con filtro de tiempo
        const query = `
            SELECT sd.*, s.location, s.sensor_type, s.is_active
            FROM sensor_data sd
            INNER JOIN sensors s ON sd.sensor_id = s.sensor_id
            WHERE sd.timestamp >= NOW() - INTERVAL '$1 hours'
            ORDER BY sd.timestamp DESC 
            LIMIT $2`;
        
        const result = await pool.query(query, [hoursNum, limitNum]);
        
        logger.info(`📊 Datos recientes solicitados: últimas ${hoursNum} horas, ${result.rows.length} registros`);
        
        res.json({
            success: true,
            hours_filter: hoursNum,
            data: result.rows,
            total: result.rows.length
        });
    } catch (error) {
        logger.error('Error obteniendo datos recientes:', error);
        res.status(500).json({ error: 'Error obteniendo datos recientes' });
    }
});

// Obtener historial de un sensor específico
app.get('/api/sensors/:sensorId/history', async (req, res) => {
    try {
        const { sensorId } = req.params;
        const { limit = 100, offset = 0, hours = 24 } = req.query;
        
        // Validar que hours sea un número válido
        const hoursNum = parseInt(hours);
        if (isNaN(hoursNum) || hoursNum <= 0) {
            return res.status(400).json({ error: 'Parámetro hours debe ser un número positivo' });
        }
        
        const query = `
            SELECT * FROM sensor_data 
            WHERE sensor_id = $1 
              AND timestamp >= NOW() - INTERVAL '$2 hours'
            ORDER BY timestamp DESC 
            LIMIT $3 OFFSET $4`;
        
        const result = await pool.query(query, [sensorId, hoursNum, limit, offset]);
        
        logger.info(`📊 Historial solicitado: ${sensorId}, últimas ${hoursNum} horas, ${result.rows.length} registros`);
        
        res.json({
            success: true,
            sensor_id: sensorId,
            hours_filter: hoursNum,
            data: result.rows,
            total: result.rows.length
        });
    } catch (error) {
        logger.error('Error obteniendo historial:', error);
        res.status(500).json({ error: 'Error obteniendo historial del sensor' });
    }
});

// Obtener estadísticas diarias
app.get('/api/stats/daily', async (req, res) => {
    try {
        const { days = 7 } = req.query;
        
        const query = `
            SELECT * FROM daily_stats 
            WHERE date >= CURRENT_DATE - INTERVAL '${days} days'
            ORDER BY date DESC, sensor_id`;
        
        const result = await pool.query(query);
        res.json({
            success: true,
            stats: result.rows
        });
    } catch (error) {
        logger.error('Error obteniendo estadísticas:', error);
        res.status(500).json({ error: 'Error obteniendo estadísticas' });
    }
});

// Obtener resumen de sensores
app.get('/api/stats/summary', async (req, res) => {
    try {
        const query = 'SELECT * FROM sensor_summary ORDER BY sensor_id';
        const result = await pool.query(query);
        
        res.json({
            success: true,
            summary: result.rows
        });
    } catch (error) {
        logger.error('Error obteniendo resumen:', error);
        res.status(500).json({ error: 'Error obteniendo resumen' });
    }
});

// Estado del servidor
app.get('/api/status', (req, res) => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const localTime = new Date().toLocaleString();
    
    res.json({
        success: true,
        server: 'ESP32 Sensor Server',
        version: '1.0.0',
        timestamp: new Date().toISOString(), // UTC para compatibilidad
        local_timestamp: localTime,          // Hora local
        timezone: timeZone,                  // Zona horaria detectada
        uptime: process.uptime()
    });
});

// Servir la aplicación web
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../web/index.html'));
});

// Manejo de errores 404
app.use('*', (req, res) => {
    res.status(404).json({ error: 'Endpoint no encontrado' });
});

// Manejo global de errores
app.use((error, req, res, next) => {
    logger.error('Error no manejado:', error);
    res.status(500).json({
        error: 'Error interno del servidor',
        message: error.message
    });
});

// Configuración de Socket.IO
io.on('connection', (socket) => {
    logger.info(`Cliente conectado: ${socket.id}`);
    
    // Enviar estado inicial al cliente recién conectado
    socket.emit('connection-status', { status: 'connected', timestamp: new Date() });
    
    socket.on('disconnect', () => {
        logger.info(`Cliente desconectado: ${socket.id}`);
    });
    
    // Permitir al cliente solicitar datos actuales
    socket.on('request-current-data', async () => {
        try {
            const [sensorsRes, recentRes] = await Promise.all([
                pool.query(`
                    SELECT s.*, 
                           COUNT(sd.id) as total_readings,
                           MAX(sd.timestamp) as last_reading,
                           MAX(sd.detection_count) as total_detections,
                           AVG(sd.temperature) as avg_temperature,
                           AVG(sd.humidity) as avg_humidity
                    FROM sensors s
                    LEFT JOIN sensor_data sd ON s.sensor_id = sd.sensor_id
                    GROUP BY s.id, s.sensor_id, s.sensor_type, s.location, s.esp32_id, 
                             s.sensor_num, s.first_seen, s.last_seen, s.is_active, 
                             s.baseline_distance, s.tolerance
                    ORDER BY s.last_seen DESC
                `),
                pool.query('SELECT * FROM recent_sensor_data ORDER BY timestamp DESC LIMIT 20')
            ]);
            
            socket.emit('sensors-update', sensorsRes.rows);
            socket.emit('recent-data-update', recentRes.rows);
        } catch (error) {
            logger.error('Error enviando datos actuales:', error);
        }
    });
});

// Iniciar servidor
const httpServer = server.listen(port, () => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const localTime = new Date().toLocaleString();
    
    logger.info(`🚀 Servidor ESP32 ejecutándose en puerto ${port}`);
    logger.info(`📊 Dashboard web: http://localhost:${port}`);
    logger.info(`🔧 API endpoint: http://localhost:${port}/api/sensor/data`);
    logger.info(`⚡ WebSocket habilitado para tiempo real`);
    logger.info(`🕒 Zona horaria detectada: ${timeZone}`);
    logger.info(`🕒 Hora local actual: ${localTime}`);
});

// Manejo graceful de shutdown
process.on('SIGTERM', () => {
    logger.info('Recibida señal SIGTERM. Cerrando servidor...');
    httpServer.close(() => {
        logger.info('Servidor cerrado.');
        pool.end(() => {
            logger.info('Pool de conexiones cerrado.');
            process.exit(0);
        });
    });
});

module.exports = app;