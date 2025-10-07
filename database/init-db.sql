-- Crear base de datos para el sistema de sensores ESP32
-- Ejecutar: psql -U postgres -f init-db.sql

-- CREATE DATABASE sensor; -- Ya existe

\c sensor;

-- 🕒 Configurar zona horaria local para la sesión
SET timezone = 'America/La_Paz'; -- Bolivia (GMT-4)
-- Si estás en Argentina, usar: SET timezone = 'America/Argentina/Buenos_Aires';
-- Para otros países, verificar: SELECT * FROM pg_timezone_names WHERE name LIKE '%tu_pais%';

-- Tabla para registrar sensores detectados automáticamente
CREATE TABLE sensors (
    id SERIAL PRIMARY KEY,
    sensor_id VARCHAR(50) UNIQUE NOT NULL, -- ej: ESP32_1_S1, ESP32_1_S2
    sensor_type VARCHAR(50) NOT NULL,      -- ej: ultrasonic_presence
    location VARCHAR(100),                 -- ej: Habitacion_1, Habitacion_2
    esp32_id INTEGER,                      -- ID del ESP32
    sensor_num INTEGER,                    -- Número del sensor (1 o 2)
    first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE,
    baseline_distance REAL,               -- Distancia base de calibración
    tolerance REAL                        -- Tolerancia en cm
);

-- Tabla para todos los datos de sensores
CREATE TABLE sensor_data (
    id SERIAL PRIMARY KEY,
    sensor_id VARCHAR(50) NOT NULL,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- Datos principales
    distance REAL,                        -- Distancia medida (value del JSON)
    temperature REAL,                     -- Temperatura del DHT11
    humidity REAL,                        -- Humedad del DHT11
    unit VARCHAR(10) DEFAULT 'cm',        -- Unidad de medida
    
    -- Metadatos del ESP32
    wifi_rssi INTEGER,                    -- Señal WiFi
    free_heap INTEGER,                    -- Memoria libre
    uptime_ms BIGINT,                     -- Tiempo de funcionamiento
    event_type VARCHAR(50),               -- Tipo de evento
    detection_count INTEGER,              -- Contador de detecciones
    
    -- Referencia al sensor
    FOREIGN KEY (sensor_id) REFERENCES sensors(sensor_id) ON DELETE CASCADE
);

-- Tabla para estadísticas por día
CREATE TABLE daily_stats (
    id SERIAL PRIMARY KEY,
    sensor_id VARCHAR(50) NOT NULL,
    date DATE NOT NULL,
    total_detections INTEGER DEFAULT 0,
    avg_temperature REAL,
    avg_humidity REAL,
    min_distance REAL,
    max_distance REAL,
    avg_distance REAL,
    
    UNIQUE(sensor_id, date),
    FOREIGN KEY (sensor_id) REFERENCES sensors(sensor_id) ON DELETE CASCADE
);

-- Índices para mejorar rendimiento
CREATE INDEX idx_sensor_data_sensor_id ON sensor_data(sensor_id);
CREATE INDEX idx_sensor_data_timestamp ON sensor_data(timestamp);
CREATE INDEX idx_daily_stats_date ON daily_stats(date);
CREATE INDEX idx_sensors_active ON sensors(is_active);

-- Vista para datos recientes de sensores
CREATE VIEW recent_sensor_data AS
SELECT 
    s.sensor_id,
    s.location,
    s.sensor_type,
    sd.distance,
    sd.temperature,
    sd.humidity,
    sd.timestamp,
    sd.detection_count,
    sd.wifi_rssi,
    s.is_active
FROM sensors s
LEFT JOIN sensor_data sd ON s.sensor_id = sd.sensor_id
WHERE sd.timestamp = (
    SELECT MAX(timestamp) 
    FROM sensor_data sd2 
    WHERE sd2.sensor_id = s.sensor_id
);

-- Vista para estadísticas generales
CREATE VIEW sensor_summary AS
SELECT 
    s.sensor_id,
    s.location,
    s.sensor_type,
    s.first_seen,
    s.last_seen,
    s.is_active,
    COUNT(sd.id) as total_readings,
    MAX(sd.detection_count) as max_detections,
    AVG(sd.temperature) as avg_temp,
    AVG(sd.humidity) as avg_humidity,
    AVG(sd.distance) as avg_distance
FROM sensors s
LEFT JOIN sensor_data sd ON s.sensor_id = sd.sensor_id
WHERE sd.timestamp >= CURRENT_DATE - INTERVAL '7 days'
GROUP BY s.sensor_id, s.location, s.sensor_type, s.first_seen, s.last_seen, s.is_active;

-- Función para actualizar estadísticas diarias automáticamente
CREATE OR REPLACE FUNCTION update_daily_stats()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO daily_stats (
        sensor_id, date, total_detections, 
        avg_temperature, avg_humidity, 
        min_distance, max_distance, avg_distance
    )
    SELECT 
        NEW.sensor_id,
        CURRENT_DATE,
        COUNT(*),
        AVG(temperature),
        AVG(humidity),
        MIN(distance),
        MAX(distance),
        AVG(distance)
    FROM sensor_data 
    WHERE sensor_id = NEW.sensor_id 
      AND DATE(timestamp) = CURRENT_DATE
    ON CONFLICT (sensor_id, date) 
    DO UPDATE SET
        total_detections = EXCLUDED.total_detections,
        avg_temperature = EXCLUDED.avg_temperature,
        avg_humidity = EXCLUDED.avg_humidity,
        min_distance = EXCLUDED.min_distance,
        max_distance = EXCLUDED.max_distance,
        avg_distance = EXCLUDED.avg_distance;
        
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para actualizar estadísticas al insertar datos
CREATE TRIGGER trigger_update_daily_stats
    AFTER INSERT ON sensor_data
    FOR EACH ROW
    EXECUTE FUNCTION update_daily_stats();

-- Crear usuario para la aplicación (opcional)
-- CREATE USER esp32_app WITH PASSWORD 'tu_password_seguro';
-- GRANT CONNECT ON DATABASE esp32_sensors TO esp32_app;
-- GRANT USAGE ON SCHEMA public TO esp32_app;
-- GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO esp32_app;
-- GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO esp32_app;

COMMIT;