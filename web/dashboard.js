class ESP32Dashboard {
    constructor() {
        this.baseUrl = '/api';
        this.updateInterval = 30000; // 30 segundos (menos frecuente porque WebSocket maneja tiempo real)
        this.charts = {};
        this.sensors = new Map();
        this.isConnected = false;
        this.realtimeConnected = false;
        this.socket = null;
        
        this.init();
    }

    async init() {
        console.log('🚀 Inicializando Dashboard ESP32');
        
        // Configurar elementos del DOM
        this.setupDOM();
        
        // Configurar event listeners
        this.setupEventListeners();
        
        // 🚀 INICIALIZAR WEBSOCKET PARA TIEMPO REAL
        this.initializeWebSocket();
        
        // Cargar datos iniciales
        await this.loadInitialData();
        
        // Iniciar actualizaciones automáticas (reducidas porque WebSocket maneja tiempo real)
        this.startAutoUpdate();
        
        console.log('✅ Dashboard inicializado correctamente');
    }

    setupDOM() {
        this.elements = {
            connectionStatus: document.getElementById('connectionStatus'),
            lastUpdate: document.getElementById('lastUpdate'),
            activeSensors: document.getElementById('activeSensors'),
            todayDetections: document.getElementById('todayDetections'),
            avgTemp: document.getElementById('avgTemp'),
            avgHumidity: document.getElementById('avgHumidity'),
            sensorsGrid: document.getElementById('sensorsGrid'),
            activityLog: document.getElementById('activityLog'),
            sensorFilter: document.getElementById('sensorFilter'),
            timeFilter: document.getElementById('timeFilter'),
            refreshBtn: document.getElementById('refreshBtn'),
            modal: document.getElementById('sensorModal'),
            modalContent: document.getElementById('sensorDetails')
        };
    }

    setupEventListeners() {
        // Botón de actualizar
        this.elements.refreshBtn.addEventListener('click', () => {
            this.refreshData();
        });

        // Filtros
        this.elements.sensorFilter.addEventListener('change', () => {
            this.loadActivityLog();
        });

        this.elements.timeFilter.addEventListener('change', () => {
            this.loadSummaryStats();
            this.loadActivityLog();
        });

        // Modal
        this.elements.modal.querySelector('.close').addEventListener('click', () => {
            this.closeModal();
        });

        window.addEventListener('click', (event) => {
            if (event.target === this.elements.modal) {
                this.closeModal();
            }
        });
    }

    async loadInitialData() {
        try {
            this.showLoading();
            
            // Cargar datos en paralelo
            await Promise.all([
                this.loadSensors(),
                this.loadSummaryStats(),
                this.loadActivityLog(),
                this.initializeCharts()
            ]);
            
            this.updateConnectionStatus(true);
            this.hideLoading();
            
        } catch (error) {
            console.error('❌ Error cargando datos iniciales:', error);
            this.updateConnectionStatus(false);
            this.showError('Error cargando datos del servidor');
        }
    }

    async loadSensors() {
        try {
            const response = await fetch(`${this.baseUrl}/sensors`);
            const data = await response.json();
            
            if (data.success) {
                this.updateSensorsDisplay(data.sensors);
                this.updateSensorFilter(data.sensors);
                
                // Guardar en cache
                data.sensors.forEach(sensor => {
                    this.sensors.set(sensor.sensor_id, sensor);
                });
            }
        } catch (error) {
            console.error('Error cargando sensores:', error);
            throw error;
        }
    }

    async loadSummaryStats() {
        try {
            const hours = this.elements.timeFilter.value;
            const [summaryRes, recentRes] = await Promise.all([
                fetch(`${this.baseUrl}/stats/summary`),
                fetch(`${this.baseUrl}/sensors/recent?hours=${hours}&limit=100`)
            ]);
            const summary = await summaryRes.json();
            const recent = await recentRes.json();
            if (summary.success && recent.success) {
                this.updateSummaryCards(summary.summary, recent.data);
            }
        } catch (error) {
            console.error('Error cargando estadísticas:', error);
            throw error;
        }
    }

    async loadActivityLog() {
        const sensorId = this.elements.sensorFilter.value;
        const hours = this.elements.timeFilter.value;
        try {
            let url = `${this.baseUrl}/sensors/recent?hours=${hours}`;
            if (sensorId !== 'all') {
                url = `${this.baseUrl}/sensors/${sensorId}/history?hours=${hours}&limit=50`;
            }
            const response = await fetch(url);
            const data = await response.json();
            if (data.success) {
                this.updateActivityLog(data.data || []);
            }
        } catch (error) {
            console.error('Error cargando actividad:', error);
            this.elements.activityLog.innerHTML = '<div class="error">Error cargando actividad</div>';
        }
    }

    updateSensorsDisplay(sensors) {
        const grid = this.elements.sensorsGrid;
        if (!sensors || sensors.length === 0) {
            grid.innerHTML = '<div class="no-data">🔍 No se han detectado sensores aún...</div>';
            return;
        }
        grid.innerHTML = sensors.map(sensor => this.createSensorCard(sensor)).join('');
        const activeSensors = sensors.filter(s => s.is_active).length;
        this.elements.activeSensors.textContent = activeSensors;
        const totalDetections = sensors.reduce((sum, sensor) => {
            return sum + (parseInt(sensor.total_detections) || parseInt(sensor.total_readings) || 0);
        }, 0);
        this.elements.todayDetections.textContent = totalDetections;
        
        // Actualizar temperaturas y humedad promedio
        const sensorsWithTemp = sensors.filter(s => s.avg_temperature);
        const sensorsWithHum = sensors.filter(s => s.avg_humidity);
        
        if (sensorsWithTemp.length > 0) {
            const avgTemp = sensorsWithTemp.reduce((sum, s) => sum + parseFloat(s.avg_temperature), 0) / sensorsWithTemp.length;
            this.elements.avgTemp.textContent = `${avgTemp.toFixed(1)}°C`;
        }
        
        if (sensorsWithHum.length > 0) {
            const avgHum = sensorsWithHum.reduce((sum, s) => sum + parseFloat(s.avg_humidity), 0) / sensorsWithHum.length;
            this.elements.avgHumidity.textContent = `${avgHum.toFixed(1)}%`;
        }
        
        console.log(`📊 Sensores actualizados: ${sensors.length} total, ${activeSensors} activos, ${totalDetections} detecciones`);
    }

    createSensorCard(sensor) {
        // Formatear última lectura (ahora ya viene en zona horaria local desde PostgreSQL)
        const lastReading = sensor.last_reading ? 
            new Date(sensor.last_reading).toLocaleString('es-ES', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            }) : 'Nunca';
        
        const statusClass = sensor.is_active ? 'active' : 'inactive';
        const statusText = sensor.is_active ? 'Activo' : 'Inactivo';
        
        // Usar el máximo número de detecciones o total de lecturas
        const detections = sensor.total_detections || sensor.total_readings || 0;
        
        // Formatear tipo de sensor
        const sensorType = sensor.sensor_type === 'ultrasonic_presence' ? 'Ultrasónico' : sensor.sensor_type;
        
        return `
            <div class="sensor-card" onclick="dashboard.showSensorDetails('${sensor.sensor_id}')">
                <div class="sensor-header">
                    <h3>${sensor.sensor_id}</h3>
                    <span class="sensor-status ${statusClass}">${statusText}</span>
                </div>
                <div class="sensor-info">
                    <div class="info-item">
                        <div class="label">📍 Ubicación</div>
                        <div class="value">${sensor.location || 'N/A'}</div>
                    </div>
                    <div class="info-item">
                        <div class="label">🔧 Tipo</div>
                        <div class="value">${sensorType}</div>
                    </div>
                    <div class="info-item">
                        <div class="label">🎯 Detecciones</div>
                        <div class="value" id="detections-${sensor.sensor_id}">${detections}</div>
                    </div>
                    <div class="info-item">
                        <div class="label">🕒 Última detección</div>
                        <div class="value" style="font-size: 0.8rem;" id="last-reading-${sensor.sensor_id}">${lastReading}</div>
                    </div>
                </div>
            </div>
        `;
    }

    updateSummaryCards(summary, recentData) {
        // Calcular estadísticas
        const activeSensors = summary.filter(s => s.is_active).length;
        const totalDetections = summary.reduce((sum, s) => sum + (s.max_detections || 0), 0);
        const avgTemp = recentData.length > 0 ? 
            recentData.reduce((sum, d) => sum + (d.temperature || 0), 0) / recentData.length : 0;
        const avgHumidity = recentData.length > 0 ? 
            recentData.reduce((sum, d) => sum + (d.humidity || 0), 0) / recentData.length : 0;

        // Actualizar elementos
        this.elements.activeSensors.textContent = activeSensors;
        this.elements.todayDetections.textContent = totalDetections;
        this.elements.avgTemp.textContent = avgTemp > 0 ? `${avgTemp.toFixed(1)}°C` : '--°C';
        this.elements.avgHumidity.textContent = avgHumidity > 0 ? `${avgHumidity.toFixed(1)}%` : '--%';
    }

    updateSensorFilter(sensors) {
        const filter = this.elements.sensorFilter;
        const currentValue = filter.value;
        
        // Limpiar opciones actuales (excepto "Todos")
        filter.innerHTML = '<option value="all">Todos los sensores</option>';
        
        // Agregar sensores
        sensors.forEach(sensor => {
            const option = document.createElement('option');
            option.value = sensor.sensor_id;
            option.textContent = `${sensor.sensor_id} (${sensor.location || 'Sin ubicación'})`;
            filter.appendChild(option);
        });
        
        // Restaurar selección si existe
        if (currentValue && [...filter.options].some(opt => opt.value === currentValue)) {
            filter.value = currentValue;
        }
    }

    updateActivityLog(data) {
        const log = this.elements.activityLog;
        
        if (!data || data.length === 0) {
            log.innerHTML = '<div class="no-data">No hay actividad reciente</div>';
            return;
        }

        log.innerHTML = data.map(item => this.createActivityItem(item)).join('');
    }

    createActivityItem(item) {
        // Formatear timestamp (ahora ya viene en zona horaria local desde PostgreSQL)
        const timestamp = new Date(item.timestamp).toLocaleString('es-ES', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const sensor = this.sensors.get(item.sensor_id);
        const location = sensor?.location || 'Ubicación desconocida';
        
        return `
            <div class="activity-item">
                <div class="timestamp">${timestamp}</div>
                <div class="sensor-name">${item.sensor_id} - ${location}</div>
                <div class="details">
                    Distancia: ${item.distance?.toFixed(2) || 'N/A'} cm | 
                    Temp: ${item.temperature?.toFixed(1) || 'N/A'}°C | 
                    Humedad: ${item.humidity?.toFixed(1) || 'N/A'}% | 
                    Detecciones: ${item.detection_count || 0}
                </div>
            </div>
        `;
    }

    async initializeCharts() {
        // Gráfico de Temperatura y Humedad
        const tempHumCtx = document.getElementById('tempHumidityChart').getContext('2d');
        this.charts.tempHumidity = new Chart(tempHumCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: 'Temperatura (°C)',
                    data: [],
                    borderColor: '#e74c3c',
                    backgroundColor: 'rgba(231, 76, 60, 0.1)',
                    tension: 0.4
                }, {
                    label: 'Humedad (%)',
                    data: [],
                    borderColor: '#3498db',
                    backgroundColor: 'rgba(52, 152, 219, 0.1)',
                    tension: 0.4,
                    yAxisID: 'y1'
                }]
            },
            options: {
                responsive: true,
                interaction: {
                    mode: 'index',
                    intersect: false,
                },
                scales: {
                    y: {
                        type: 'linear',
                        display: true,
                        position: 'left',
                        title: {
                            display: true,
                            text: 'Temperatura (°C)'
                        }
                    },
                    y1: {
                        type: 'linear',
                        display: true,
                        position: 'right',
                        title: {
                            display: true,
                            text: 'Humedad (%)'
                        },
                        grid: {
                            drawOnChartArea: false,
                        },
                    }
                }
            }
        });

        // Gráfico de Detecciones
        const detectionsCtx = document.getElementById('detectionsChart').getContext('2d');
        this.charts.detections = new Chart(detectionsCtx, {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Detecciones',
                    data: [],
                    backgroundColor: ['#3498db', '#e74c3c', '#2ecc71', '#f39c12'],
                    borderColor: ['#2980b9', '#c0392b', '#27ae60', '#e67e22'],
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                scales: {
                    y: {
                        beginAtZero: true,
                        title: {
                            display: true,
                            text: 'Número de Detecciones'
                        }
                    }
                }
            }
        });

        await this.updateChartsData();
    }

    async updateChartsData() {
        try {
            // Cargar datos para gráficos
            const [recentRes, statsRes] = await Promise.all([
                fetch(`${this.baseUrl}/sensors/recent`),
                fetch(`${this.baseUrl}/stats/summary`)
            ]);
            
            const recent = await recentRes.json();
            const stats = await statsRes.json();
            
            if (recent.success) {
                this.updateTempHumidityChart(recent.data);
            }
            
            if (stats.success) {
                this.updateDetectionsChart(stats.summary);
            }
        } catch (error) {
            console.error('Error actualizando gráficos:', error);
        }
    }

    updateTempHumidityChart(data) {
        if (!data || data.length === 0) return;
        
        // Agrupar por ubicación y ordenar por tiempo
        const groupedData = data.reduce((acc, item) => {
            if (item.temperature && item.humidity) {
                const location = item.location || item.sensor_id;
                if (!acc[location]) acc[location] = [];
                acc[location].push({
                    timestamp: new Date(item.timestamp),
                    temperature: item.temperature,
                    humidity: item.humidity
                });
            }
            return acc;
        }, {});
        
        // Usar datos de la primera ubicación para el gráfico
        const firstLocation = Object.keys(groupedData)[0];
        if (firstLocation) {
            const locationData = groupedData[firstLocation]
                .sort((a, b) => a.timestamp - b.timestamp)
                .slice(-10); // Últimas 10 lecturas
            
            const labels = locationData.map(d => d.timestamp.toLocaleTimeString());
            const tempData = locationData.map(d => d.temperature);
            const humidityData = locationData.map(d => d.humidity);
            
            this.charts.tempHumidity.data.labels = labels;
            this.charts.tempHumidity.data.datasets[0].data = tempData;
            this.charts.tempHumidity.data.datasets[1].data = humidityData;
            this.charts.tempHumidity.update();
        }
    }

    updateDetectionsChart(summary) {
        const labels = summary.map(s => s.sensor_id);
        const detections = summary.map(s => s.max_detections || 0);
        
        this.charts.detections.data.labels = labels;
        this.charts.detections.data.datasets[0].data = detections;
        this.charts.detections.update();
    }

    async showSensorDetails(sensorId) {
        try {
            const response = await fetch(`${this.baseUrl}/sensors/${sensorId}/history?limit=10`);
            const data = await response.json();
            
            if (data.success) {
                const sensor = this.sensors.get(sensorId);
                const details = this.createSensorDetailsHTML(sensor, data.data);
                this.elements.modalContent.innerHTML = details;
                this.elements.modal.style.display = 'block';
            }
        } catch (error) {
            console.error('Error cargando detalles del sensor:', error);
            this.showError('Error cargando detalles del sensor');
        }
    }

    createSensorDetailsHTML(sensor, history) {
        const lastReading = history.length > 0 ? history[0] : null;
        
        return `
            <h2>Detalles del Sensor: ${sensor.sensor_id}</h2>
            <div style="margin: 20px 0;">
                <p><strong>Ubicación:</strong> ${sensor.location || 'N/A'}</p>
                <p><strong>Tipo:</strong> ${sensor.sensor_type}</p>
                <p><strong>Primera detección:</strong> ${new Date(sensor.first_seen).toLocaleString()}</p>
                <p><strong>Última actividad:</strong> ${new Date(sensor.last_seen).toLocaleString()}</p>
                <p><strong>Estado:</strong> ${sensor.is_active ? 'Activo' : 'Inactivo'}</p>
                <p><strong>Total de lecturas:</strong> ${sensor.total_readings || 0}</p>
            </div>
            
            ${lastReading ? `
                <h3>Última Lectura</h3>
                <div style="background: #f8f9fa; padding: 15px; border-radius: 8px; margin: 10px 0;">
                    <p><strong>Distancia:</strong> ${lastReading.distance?.toFixed(2) || 'N/A'} cm</p>
                    <p><strong>Temperatura:</strong> ${lastReading.temperature?.toFixed(1) || 'N/A'}°C</p>
                    <p><strong>Humedad:</strong> ${lastReading.humidity?.toFixed(1) || 'N/A'}%</p>
                    <p><strong>Detecciones:</strong> ${lastReading.detection_count || 0}</p>
                    <p><strong>WiFi RSSI:</strong> ${lastReading.wifi_rssi || 'N/A'} dBm</p>
                    <p><strong>Memoria libre:</strong> ${lastReading.free_heap || 'N/A'} bytes</p>
                </div>
            ` : '<p>No hay lecturas disponibles</p>'}
            
            <h3>Historial Reciente (${history.length} lecturas)</h3>
            <div style="max-height: 200px; overflow-y: auto;">
                ${history.map(h => `
                    <div style="padding: 8px; border-bottom: 1px solid #eee;">
                        <small>${new Date(h.timestamp).toLocaleString()}</small><br>
                        Distancia: ${h.distance?.toFixed(2) || 'N/A'} cm, 
                        Temp: ${h.temperature?.toFixed(1) || 'N/A'}°C, 
                        Humedad: ${h.humidity?.toFixed(1) || 'N/A'}%
                    </div>
                `).join('')}
            </div>
        `;
    }

    closeModal() {
        this.elements.modal.style.display = 'none';
    }

    updateConnectionStatus(connected) {
        this.isConnected = connected;
        const status = this.elements.connectionStatus;
        
        if (connected) {
            status.className = 'status online';
            status.innerHTML = '<i class="fas fa-circle"></i> Conectado';
        } else {
            status.className = 'status offline';
            status.innerHTML = '<i class="fas fa-circle"></i> Desconectado';
        }
        
        this.elements.lastUpdate.textContent = `Última actualización: ${new Date().toLocaleTimeString()}`;
    }

    showLoading() {
        // Implementar indicador de carga si es necesario
    }

    hideLoading() {
        // Ocultar indicador de carga
    }

    showError(message) {
        console.error('Error:', message);
        // Implementar notificación de error
    }

    async refreshData() {
        console.log('🔄 Actualizando datos...');
        await this.loadInitialData();
    }

    // 🚀 FUNCIONES WEBSOCKET PARA TIEMPO REAL
    initializeWebSocket() {
        console.log('⚡ Conectando WebSocket para tiempo real...');
        
        this.socket = io();
        
        // Eventos de conexión
        this.socket.on('connect', () => {
            console.log('✅ WebSocket conectado - ¡Tiempo real habilitado!');
            this.realtimeConnected = true;
            this.updateRealtimeStatus(true);
            
            // Solicitar datos actuales al conectar
            this.socket.emit('request-current-data');
        });
        
        this.socket.on('disconnect', () => {
            console.log('❌ WebSocket desconectado');
            this.realtimeConnected = false;
            this.updateRealtimeStatus(false);
        });
        
        // 🔥 EVENTO PRINCIPAL: Nuevos datos del ESP32 en TIEMPO REAL
        this.socket.on('new-sensor-data', (data) => {
            console.log('🚀 ¡Datos nuevos en tiempo real!', data);
            
            // Actualizar UI inmediatamente
            this.handleRealtimeData(data);
            
            // Mostrar notificación visual
            this.showRealtimeNotification(data);
        });
        
        // Actualización de lista de sensores
        this.socket.on('sensors-update', (sensors) => {
            console.log('📡 Lista de sensores actualizada');
            this.updateSensorsDisplay(sensors);
        });
        
        // Actualización de datos recientes
        this.socket.on('recent-data-update', (recentData) => {
            console.log('📊 Datos recientes actualizados');
            this.updateActivityLog(recentData);
            this.updateChartsWithRealtimeData(recentData);
        });
        
        // Estado de conexión del servidor
        this.socket.on('connection-status', (status) => {
            console.log('🔗 Estado de conexión:', status);
        });
    }
    
    handleRealtimeData(data) {
        // Actualizar sensor en cache
        this.sensors.set(data.sensor_id, data.original);
        
        // Actualizar contadores en tiempo real
        this.updateRealtimeCounters(data);
        
        // 🚀 Actualizar campos específicos del sensor en tiempo real
        this.updateSensorCardRealtime(data);
        
        // Animar el sensor que envió datos
        this.highlightSensor(data.sensor_id);
        
        // Actualizar timestamp
        this.elements.lastUpdate.textContent = `Última actualización: ${new Date().toLocaleTimeString()}`;
    }
    
    updateSensorCardRealtime(data) {
        const sensorId = data.sensor_id;
        
        // Actualizar contador de detecciones en la tarjeta
        const detectionsElement = document.getElementById(`detections-${sensorId}`);
        if (detectionsElement && data.original.metadata?.count) {
            const newCount = data.original.metadata.count;
            detectionsElement.textContent = newCount;
            
            // Animación de actualización
            detectionsElement.style.color = '#27ae60';
            detectionsElement.style.fontWeight = 'bold';
            detectionsElement.style.transform = 'scale(1.2)';
            
            setTimeout(() => {
                detectionsElement.style.color = '#2c3e50';
                detectionsElement.style.fontWeight = '700';
                detectionsElement.style.transform = 'scale(1)';
            }, 1000);
        }
        
        // Actualizar última lectura
        const lastReadingElement = document.getElementById(`last-reading-${sensorId}`);
        if (lastReadingElement) {
            const now = new Date().toLocaleString('es-ES', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
            lastReadingElement.textContent = now;
            
            // Efecto de parpadeo
            lastReadingElement.style.backgroundColor = '#3498db';
            lastReadingElement.style.color = 'white';
            lastReadingElement.style.padding = '2px 6px';
            lastReadingElement.style.borderRadius = '4px';
            
            setTimeout(() => {
                lastReadingElement.style.backgroundColor = 'transparent';
                lastReadingElement.style.color = '#2c3e50';
                lastReadingElement.style.padding = '0';
            }, 1500);
        }
    }
    
    updateRealtimeCounters(data) {
        // Incrementar detecciones si es un evento de presencia
        if (data.original.metadata?.event_type === 'presence_detected') {
            const currentDetections = parseInt(this.elements.todayDetections.textContent) || 0;
            this.elements.todayDetections.textContent = currentDetections + 1;
            
            // Animación del contador
            this.elements.todayDetections.style.transform = 'scale(1.2)';
            setTimeout(() => {
                this.elements.todayDetections.style.transform = 'scale(1)';
            }, 300);
        }
        
        // Actualizar temperatura y humedad si están disponibles
        if (data.original.temperature) {
            this.elements.avgTemp.textContent = `${data.original.temperature.toFixed(1)}°C`;
        }
        if (data.original.humidity) {
            this.elements.avgHumidity.textContent = `${data.original.humidity.toFixed(1)}%`;
        }
    }
    
    highlightSensor(sensorId) {
        const sensorCards = document.querySelectorAll('.sensor-card');
        sensorCards.forEach(card => {
            const cardTitle = card.querySelector('h3');
            if (cardTitle && cardTitle.textContent === sensorId) {
                // Efecto de destello
                card.style.boxShadow = '0 0 20px #3498db';
                card.style.transform = 'scale(1.05)';
                
                setTimeout(() => {
                    card.style.boxShadow = '';
                    card.style.transform = '';
                }, 1000);
            }
        });
    }
    
    showRealtimeNotification(data) {
        // Crear notificación temporal
        const notification = document.createElement('div');
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #27ae60;
            color: white;
            padding: 15px 20px;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            z-index: 1000;
            transition: all 0.3s ease;
            font-family: inherit;
        `;
        
        const location = data.original.location || data.sensor_id;
        notification.innerHTML = `
            <strong>🚀 Detección en tiempo real</strong><br>
            <small>${location} - ${data.original.value?.toFixed(2) || 'N/A'} cm</small>
        `;
        
        document.body.appendChild(notification);
        
        // Remover después de 3 segundos
        setTimeout(() => {
            notification.style.opacity = '0';
            notification.style.transform = 'translateX(100%)';
            setTimeout(() => {
                document.body.removeChild(notification);
            }, 300);
        }, 3000);
    }
    
    updateRealtimeStatus(connected) {
        const status = document.getElementById('connectionStatus');
        if (connected) {
            status.innerHTML = '<i class="fas fa-circle"></i> Tiempo Real Activo';
            status.className = 'status online';
        } else {
            status.innerHTML = '<i class="fas fa-circle"></i> Reconectando...';
            status.className = 'status offline';
        }
    }
    
    updateChartsWithRealtimeData(recentData) {
        // Solo actualizar si hay datos nuevos
        if (recentData && recentData.length > 0) {
            this.updateTempHumidityChart(recentData);
            
            // Actualizar gráfico de detecciones basado en los datos recientes
            const detectionCounts = {};
            recentData.forEach(item => {
                if (!detectionCounts[item.sensor_id]) {
                    detectionCounts[item.sensor_id] = 0;
                }
                detectionCounts[item.sensor_id] += item.detection_count || 0;
            });
            
            const labels = Object.keys(detectionCounts);
            const data = Object.values(detectionCounts);
            
            if (this.charts.detections && labels.length > 0) {
                this.charts.detections.data.labels = labels;
                this.charts.detections.data.datasets[0].data = data;
                this.charts.detections.update('none'); // Actualización sin animación para tiempo real
            }
        }
    }

    startAutoUpdate() {
        setInterval(async () => {
            if (this.isConnected) {
                try {
                    await this.refreshData();
                } catch (error) {
                    console.error('Error en actualización automática:', error);
                    this.updateConnectionStatus(false);
                }
            }
        }, this.updateInterval);
        
        console.log(`⏰ Actualización automática cada ${this.updateInterval/1000} segundos`);
    }
}

// Inicializar dashboard cuando la página carga
let dashboard;
document.addEventListener('DOMContentLoaded', () => {
    dashboard = new ESP32Dashboard();
});

// Hacer disponible globalmente para debugging
window.dashboard = dashboard;