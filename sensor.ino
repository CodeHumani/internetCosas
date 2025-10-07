#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include "DHT.h"

// ====== WiFi ======
const char* ssid     = "marty";
const char* password = "marty123";

const unsigned long WIFI_RECONNECT_INTERVAL_MS = 10000;
const unsigned long WIFI_RECONNECT_CHECK_MS    = 5000;
unsigned long lastWifiAttempt = 0;
bool wifiConnecting = false;

// ====== Servidor ======
const char* serverURL = "http://192.168.137.143:3000/api/sensor/data";
const char* apiKey    = "Medrano73697178";

// ====== Pines ======
#define TRIG1 19
#define ECHO1 18
#define LED1  14

#define TRIG2 17
#define ECHO2 16
#define LED2  4

#define DHTPIN 13
#define DHTTYPE DHT11

DHT dht1(DHTPIN, DHTTYPE);

// ====== Parámetros de medición ======
const float  DISTANCIA_BASE = 10.0;   // cm
const float  TOLERANCIA     = 3.0;    // cm
const float  MIN_VALID_CM   = 2.0;
const float  MAX_VALID_CM   = 400.0;
const unsigned long TIEMPO_LED = 5000; // ms

// ====== Estado ======
unsigned long tLed1 = 0, tLed2 = 0;
bool ledOn1 = false, ledOn2 = false;
bool armado1 = true, armado2 = true;
int  contador1 = 0, contador2 = 0;

// ====== HTTP ======
const int SENSOR_ID   = 1;
const int MAX_RETRIES = 3;
int retryCount = 0;

// ====== Utilidades ======
static inline void swapf(float &a, float &b) { float t = a; a = b; b = t; }
float median3(float a, float b, float c) {
  if (a > b) swapf(a, b);
  if (b > c) swapf(b, c);
  if (a > b) swapf(a, b);
  return b;
}

float medirDistanciaCrudo(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long dur = pulseIn(echoPin, HIGH, 30000);
  if (dur == 0) return -1;
  float dist = (dur * 0.034f) / 2.0f;
  return dist;
}

float medirDistancia(int trigPin, int echoPin) {
  float a = medirDistanciaCrudo(trigPin, echoPin); delay(10);
  float b = medirDistanciaCrudo(trigPin, echoPin); delay(10);
  float c = medirDistanciaCrudo(trigPin, echoPin);
  float d = median3(a, b, c);
  if (d < MIN_VALID_CM || d > MAX_VALID_CM) return -1;
  return d;
}

inline bool fueraDeBanda(float d) {
  if (d < 0) return false;
  const float low  = DISTANCIA_BASE - TOLERANCIA;
  const float high = DISTANCIA_BASE + TOLERANCIA;
  return (d < low) || (d > high);
}

// ====== WiFi ======
void connectToWiFiBlocking() {
  Serial.print("Conectando a WiFi: ");
  Serial.println(ssid);
  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, password);
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi conectado. IP: " + WiFi.localIP().toString());
  } else {
    Serial.println("\nNo se pudo conectar a WiFi (arranque). Continuando...");
  }
}

void maintainWiFi() {
  unsigned long now = millis();
  if (WiFi.status() == WL_CONNECTED) {
    wifiConnecting = false;
    return;
  }
  if (!wifiConnecting && (now - lastWifiAttempt >= WIFI_RECONNECT_INTERVAL_MS)) {
    Serial.println("WiFi desconectado, intentando reconectar...");
    if (String(WiFi.SSID()).length() == 0) {
      WiFi.begin(ssid, password);
    } else {
      WiFi.reconnect();
    }
    wifiConnecting = true;
    lastWifiAttempt = now;
  }
  if (wifiConnecting && (now - lastWifiAttempt >= WIFI_RECONNECT_CHECK_MS)) {
    if (WiFi.status() == WL_CONNECTED) {
      Serial.println("WiFi reconectado. IP: " + WiFi.localIP().toString());
    } else {
      Serial.println("Reintento WiFi fallido.");
    }
    wifiConnecting = false;
  }
}

// ====== HTTP Event ======
void sendDetectionEvent(int sensorNum, float distancia, float temp, float hum) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi no conectado: evento no enviado.");
    return;
  }

  HTTPClient http;
  http.begin(serverURL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-API-Key", apiKey);
  http.setTimeout(5000);

  DynamicJsonDocument data(1024);
  data["sensor_id"]   = "ESP32_" + String(SENSOR_ID) + "_S" + String(sensorNum);
  data["sensor_type"] = "ultrasonic_presence";
  data["value"]       = distancia;
  data["unit"]        = "cm";
  data["temperature"] = temp;
  data["humidity"]    = hum;
  data["location"]    = (sensorNum == 1) ? "Habitacion_1" : "Habitacion_2";

  JsonObject meta = data.createNestedObject("metadata");
  meta["esp32_id"]   = SENSOR_ID;
  meta["sensor_num"] = sensorNum;
  meta["baseline"]   = DISTANCIA_BASE;
  meta["tolerance"]  = TOLERANCIA;
  meta["wifi_rssi"]  = WiFi.RSSI();
  meta["free_heap"]  = ESP.getFreeHeap();
  meta["uptime_ms"]  = millis();
  meta["event_type"] = "presence_detected";
  meta["count"]      = (sensorNum == 1) ? contador1 : contador2;

  String json;
  serializeJson(data, json);
  Serial.println("Enviando evento: " + json);

  int code = http.POST(json);
  if (code >= 200 && code < 300) {
    Serial.printf("Evento enviado (HTTP %d)\n", code);
    retryCount = 0;
  } else {
    Serial.println("Error enviando evento: " + String(code));
    retryCount++;
    if (retryCount >= MAX_RETRIES) {
      Serial.println("Máximo número de reintentos alcanzado");
      retryCount = 0;
    }
  }
  http.end();
}

// ====== DHT ======
void leerDHT11(float &temp, float &hum) {
  temp = dht1.readTemperature();
  hum = dht1.readHumidity();

  if (isnan(temp) || isnan(hum)) {
    Serial.println("Lectura fallida del DHT11, reintentando...");
    temp = dht1.readTemperature();
    hum = dht1.readHumidity();
  }

  Serial.printf("Temperatura: %.2f °C | Humedad: %.2f %%\n", temp, hum);
}

// ====== SETUP / LOOP ======
void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("=== ESP32: Monitoreo Ultrasónico + DHT11 ===");

  pinMode(TRIG1, OUTPUT);
  pinMode(ECHO1, INPUT);
  pinMode(LED1, OUTPUT);

  pinMode(TRIG2, OUTPUT);
  pinMode(ECHO2, INPUT);
  pinMode(LED2, OUTPUT);

  digitalWrite(LED1, LOW);
  digitalWrite(LED2, LOW);

  dht1.begin();
  connectToWiFiBlocking();
  Serial.println("Sistema inicializado.");
}

void loop() {
  maintainWiFi();

  unsigned long ahora = millis();
  float temp = 0, hum = 0;
  leerDHT11(temp, hum);

  // --- Sensor 1 ---
  float d1 = medirDistancia(TRIG1, ECHO1);
  if (armado1 && fueraDeBanda(d1)) {
    ledOn1 = true; tLed1 = ahora; armado1 = false; contador1++;
    digitalWrite(LED1, HIGH);
    Serial.printf("Sensor 1: ACTIVADO (#%d), dist=%.2f cm\n", contador1, d1);
    sendDetectionEvent(1, d1, temp, hum);
  }
  if (!armado1 && d1 >= 0) {
    float low = DISTANCIA_BASE - TOLERANCIA;
    float high = DISTANCIA_BASE + TOLERANCIA;
    if (d1 >= low && d1 <= high) armado1 = true;
  }

  // --- Sensor 2 ---
  float d2 = medirDistancia(TRIG2, ECHO2);
  if (armado2 && fueraDeBanda(d2)) {
    ledOn2 = true; tLed2 = ahora; armado2 = false; contador2++;
    digitalWrite(LED2, HIGH);
    Serial.printf("Sensor 2: ACTIVADO (#%d), dist=%.2f cm\n", contador2, d2);
    sendDetectionEvent(2, d2, temp, hum);
  }
  if (!armado2 && d2 >= 0) {
    float low = DISTANCIA_BASE - TOLERANCIA;
    float high = DISTANCIA_BASE + TOLERANCIA;
    if (d2 >= low && d2 <= high) armado2 = true;
  }

  // Apagar LEDs
  if (ledOn1 && (ahora - tLed1 >= TIEMPO_LED)) { digitalWrite(LED1, LOW); ledOn1 = false; }
  if (ledOn2 && (ahora - tLed2 >= TIEMPO_LED)) { digitalWrite(LED2, LOW); ledOn2 = false; }

  delay(500);
}