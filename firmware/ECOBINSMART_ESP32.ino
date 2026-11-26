#include <WiFi.h>
#include <WebServer.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <time.h>

#if __has_include("secrets.h")
#include "secrets.h"
#endif

#ifndef WIFI_SSID
#define WIFI_SSID ""
#endif
#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD ""
#endif
#ifndef SUPABASE_URL
#define SUPABASE_URL ""
#endif
#ifndef SUPABASE_ANON_KEY
#define SUPABASE_ANON_KEY ""
#endif
#ifndef SUPABASE_DEVICE_TOKEN
#define SUPABASE_DEVICE_TOKEN ""
#endif
#ifndef SUPABASE_CA_CERT
#define SUPABASE_CA_CERT ""
#endif

// Pinout ESP32-C3 SuperMini; verify GPIO labels for the specific board revision.
static const uint8_t TRIG_PIN = 4;
static const uint8_t ECHO_PIN = 5;
static const uint8_t BUZZER_PIN = 6;
static const char *AP_SSID = "ECOBINSMART";
static const char *SETTINGS_FILE = "/settings.json";
static const char *COLLECTIONS_FILE = "/collections.json";
static const char *PIKET_FILE = "/piket.json";
static const uint32_t READ_INTERVAL_MS = 1500, SENSOR_STALE_MS = 6000, ECHO_TIMEOUT_US = 28000;
static const uint8_t HISTORY_SIZE = 60, NOTIFICATION_SIZE = 30, COLLECTION_SIZE = 20, TASK_COUNT = 5;

WebServer server(80);

struct Settings {
  float emptyDistance = 30, fullDistance = 5;
  uint8_t nearThreshold = 75, fullThreshold = 89;
  bool alarmEnabled = true;
  char alarmPattern[16] = "intermittent";
  uint16_t alarmCooldown = 30;
} settings;

struct Sample { uint32_t uptime; float distance; uint8_t fill; };
struct Notice { uint32_t id, uptime; char type[20], message[96]; bool read; };
struct Collection { uint32_t uptime; uint8_t before; int16_t after; bool verified; };
struct Task { char id[12], title[40]; bool done; uint32_t updatedAt; };

Sample history[HISTORY_SIZE];
Notice notices[NOTIFICATION_SIZE];
Collection collections[COLLECTION_SIZE];
Task tasks[TASK_COUNT] = {
  {"sweep", "Menyapu lantai", false, 0}, {"mop", "Mengepel lantai", false, 0},
  {"board", "Membersihkan papan tulis", false, 0}, {"desks", "Merapikan meja dan kursi", false, 0},
  {"empty", "Mengosongkan tempat sampah", false, 0}
};
uint8_t historyCount = 0, historyNext = 0, noticeCount = 0, noticeNext = 0;
uint8_t collectionCount = 0, collectionNext = 0, lastFill = 0;
uint32_t lastRead = 0, lastGoodRead = 0, failedReadings = 0, pendingCollection = 0;
uint32_t lastAlarm = 0, buzzerChanged = 0;
bool sensorValid = false, alarmLatched = false, buzzerActive = false, buzzerTest = false;
uint8_t buzzerStep = 0;
String piketNote;
float distanceCm = NAN;
bool storageReady = false;
uint32_t lastCloudWrite = 0;
uint32_t lastCloudConnect = 0;

uint8_t percentFor(float distance) {
  if (settings.emptyDistance <= settings.fullDistance) return 0;
  float value = (settings.emptyDistance - distance) * 100.0f /
                (settings.emptyDistance - settings.fullDistance);
  return static_cast<uint8_t>(constrain(lroundf(value), 0, 100));
}

void notify(const char *type, const String &message) {
  Notice &item = notices[noticeNext];
  item.id = millis() ? millis() : 1;
  item.uptime = millis();
  strlcpy(item.type, type, sizeof(item.type));
  strlcpy(item.message, message.c_str(), sizeof(item.message));
  item.read = false;
  noticeNext = (noticeNext + 1) % NOTIFICATION_SIZE;
  if (noticeCount < NOTIFICATION_SIZE) noticeCount++;
}

void respond(int code, JsonDocument &doc) {
  String json;
  serializeJson(doc, json);
  server.send(code, "application/json; charset=utf-8", json);
}
void fail(int code, const String &message) {
  DynamicJsonDocument doc(192);
  doc["error"] = message;
  respond(code, doc);
}
bool requestJson(DynamicJsonDocument &doc) {
  return server.hasArg("plain") && !deserializeJson(doc, server.arg("plain"));
}

bool persistArray(const char *path, JsonDocument &doc) {
  if (!storageReady) return false;
  String temporary = String(path) + ".tmp";
  File file = LittleFS.open(temporary, "w");
  if (!file) { Serial.printf("Tidak dapat menulis %s\n", temporary.c_str()); return false; }
  bool success = serializeJson(doc, file) > 0;
  file.flush();
  file.close();
  if (!success) {
    LittleFS.remove(temporary);
    Serial.printf("Gagal menulis konfigurasi sementara %s\n", temporary.c_str());
    return false;
  }
  LittleFS.remove(path);
  if (!LittleFS.rename(temporary, path)) {
    Serial.printf("Gagal mengganti file %s\n", path);
    return false;
  }
  return true;
}

bool saveSettings() {
  DynamicJsonDocument doc(512);
  doc["emptyDistance"] = settings.emptyDistance;
  doc["fullDistance"] = settings.fullDistance;
  doc["nearThreshold"] = settings.nearThreshold;
  doc["fullThreshold"] = settings.fullThreshold;
  doc["alarmEnabled"] = settings.alarmEnabled;
  doc["alarmPattern"] = settings.alarmPattern;
  doc["alarmCooldown"] = settings.alarmCooldown;
  return persistArray(SETTINGS_FILE, doc);
}
void loadSettings() {
  if (!LittleFS.exists(SETTINGS_FILE)) { saveSettings(); return; }
  File file = LittleFS.open(SETTINGS_FILE, "r");
  DynamicJsonDocument doc(512);
  DeserializationError error = deserializeJson(doc, file);
  file.close();
  if (error) { Serial.printf("Settings rusak: %s\n", error.c_str()); saveSettings(); return; }
  settings.emptyDistance = doc["emptyDistance"] | 30.0f;
  settings.fullDistance = doc["fullDistance"] | 5.0f;
  settings.nearThreshold = doc["nearThreshold"] | 75;
  settings.fullThreshold = doc["fullThreshold"] | 89;
  settings.alarmEnabled = doc["alarmEnabled"] | true;
  strlcpy(settings.alarmPattern, doc["alarmPattern"] | "intermittent", sizeof(settings.alarmPattern));
  settings.alarmCooldown = doc["alarmCooldown"] | 30;
  if (settings.emptyDistance <= settings.fullDistance || settings.emptyDistance > 400 ||
      settings.fullDistance < 2 || settings.nearThreshold < 50 ||
      settings.nearThreshold >= settings.fullThreshold || settings.fullThreshold > 100 ||
      settings.alarmCooldown < 10 || settings.alarmCooldown > 600) {
    settings = Settings();
    saveSettings();
  }
}
bool saveCollections() {
  DynamicJsonDocument doc(4096);
  JsonArray items = doc.to<JsonArray>();
  for (uint8_t i = 0; i < collectionCount; ++i) {
    uint8_t ix = (collectionNext + COLLECTION_SIZE - collectionCount + i) % COLLECTION_SIZE;
    JsonObject item = items.createNestedObject();
    item["uptime"] = collections[ix].uptime; item["before"] = collections[ix].before;
    if (collections[ix].after < 0) item["after"] = nullptr;
    else item["after"] = collections[ix].after;
    item["verified"] = collections[ix].verified;
  }
  return persistArray(COLLECTIONS_FILE, doc);
}
void loadCollections() {
  if (!LittleFS.exists(COLLECTIONS_FILE)) return;
  File file = LittleFS.open(COLLECTIONS_FILE, "r");
  DynamicJsonDocument doc(4096);
  DeserializationError error = deserializeJson(doc, file);
  file.close();
  if (error || !doc.is<JsonArray>()) { Serial.println("Log pengosongan tidak valid."); return; }
  for (JsonObject item : doc.as<JsonArray>()) {
    Collection &row = collections[collectionNext];
    row.uptime = item["uptime"] | 0; row.before = item["before"] | 0;
    row.after = item["after"] | -1; row.verified = item["verified"] | false;
    if (!row.verified) pendingCollection = row.uptime;
    collectionNext = (collectionNext + 1) % COLLECTION_SIZE;
    if (collectionCount < COLLECTION_SIZE) collectionCount++;
  }
}
bool savePiket() {
  DynamicJsonDocument doc(2048);
  JsonArray array = doc.createNestedArray("tasks");
  for (Task &task : tasks) {
    JsonObject row = array.createNestedObject();
    row["id"] = task.id; row["title"] = task.title; row["done"] = task.done; row["updatedAt"] = task.updatedAt;
  }
  doc["note"] = piketNote;
  return persistArray(PIKET_FILE, doc);
}
void loadPiket() {
  if (!LittleFS.exists(PIKET_FILE)) { savePiket(); return; }
  File file = LittleFS.open(PIKET_FILE, "r");
  DynamicJsonDocument doc(2048);
  DeserializationError error = deserializeJson(doc, file);
  file.close();
  if (error) { Serial.println("Checklist tidak valid; gunakan daftar default."); return; }
  piketNote = doc["note"] | "";
  for (JsonObject row : doc["tasks"].as<JsonArray>()) {
    for (Task &task : tasks) if (String(row["id"] | "") == task.id) {
      task.done = row["done"] | false; task.updatedAt = row["updatedAt"] | 0;
    }
  }
}

float oneReading() {
  digitalWrite(TRIG_PIN, LOW); delayMicroseconds(3);
  digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10); digitalWrite(TRIG_PIN, LOW);
  unsigned long duration = pulseIn(ECHO_PIN, HIGH, ECHO_TIMEOUT_US);
  if (!duration) return NAN;
  float cm = duration * 0.0343f / 2.0f;
  return cm >= 2 && cm <= 400 ? cm : NAN;
}
float filteredReading() {
  float data[5]; uint8_t count = 0;
  for (uint8_t i = 0; i < 5; ++i) {
    float value = oneReading();
    if (isfinite(value)) data[count++] = value;
    delay(35);
  }
  if (count < 3) return NAN;
  for (uint8_t i = 0; i < count; ++i) for (uint8_t j = i + 1; j < count; ++j)
    if (data[j] < data[i]) { float swap = data[i]; data[i] = data[j]; data[j] = swap; }
  return data[count / 2];
}
void verifyCollection(uint8_t fill) {
  if (!pendingCollection || fill > 15) return;
  for (uint8_t i = 0; i < collectionCount; ++i) {
    uint8_t ix = (collectionNext + COLLECTION_SIZE - collectionCount + i) % COLLECTION_SIZE;
    if (collections[ix].uptime == pendingCollection && !collections[ix].verified) {
      collections[ix].after = fill; collections[ix].verified = true;
      if (!saveCollections()) {
        collections[ix].verified = false;
        collections[ix].after = -1;
        return;
      }
      pendingCollection = 0;
      notify("collection", "Pengosongan diverifikasi sensor (kapasitas di bawah 15%).");
      break;
    }
  }
}
void takeSample() {
  float next = filteredReading();
  if (!isfinite(next)) {
    ++failedReadings; sensorValid = false; noTone(BUZZER_PIN); buzzerActive = false;
    if (failedReadings == 3 || failedReadings % 20 == 0) notify("sensor_error", "HC-SR04 tidak memberikan pembacaan valid.");
    Serial.printf("Gagal baca HC-SR04; total gagal %lu\n", static_cast<unsigned long>(failedReadings));
    return;
  }
  distanceCm = next; lastFill = percentFor(next); sensorValid = true; lastGoodRead = millis();
  history[historyNext] = {lastGoodRead, distanceCm, lastFill};
  historyNext = (historyNext + 1) % HISTORY_SIZE;
  if (historyCount < HISTORY_SIZE) historyCount++;
  if (lastFill >= settings.fullThreshold && (historyCount == 1 || history[(historyNext + HISTORY_SIZE - 2) % HISTORY_SIZE].fill < settings.fullThreshold))
    notify("full", "Kapasitas sampah telah mencapai batas PENUH.");
  else if (lastFill >= settings.nearThreshold && (historyCount == 1 || history[(historyNext + HISTORY_SIZE - 2) % HISTORY_SIZE].fill < settings.nearThreshold))
    notify("near_full", "Kapasitas sampah hampir penuh.");
  verifyCollection(lastFill);
  Serial.printf("HC-SR04 %.1f cm; estimasi %u%%\n", distanceCm, lastFill);
}

void handleSensor() {
  DynamicJsonDocument doc(384);
  bool fresh = sensorValid && millis() - lastGoodRead <= SENSOR_STALE_MS;
  doc["sensorConnected"] = fresh; doc["failedReadings"] = failedReadings;
  if (fresh) {
    doc["distance"] = distanceCm; doc["fillPercentage"] = lastFill;
    doc["status"] = lastFill >= 89 ? "PENUH" :
      lastFill >= 75 ? "HAMPIR PENUH" : lastFill >= 50 ? "SEDANG" : "AMAN";
    doc["timestamp"] = lastGoodRead;
  } else {
    doc["distance"] = nullptr; doc["fillPercentage"] = nullptr;
    doc["status"] = "SENSOR_ERROR"; doc["timestamp"] = nullptr;
    doc["error"] = "HC-SR04 tidak memberikan pembacaan valid.";
  }
  respond(200, doc);
}
void handleStatus() {
  DynamicJsonDocument doc(256);
  doc["deviceStatus"] = "online";
  doc["device"] = "ESP32-C3";
  doc["ssid"] = "ECOBINSMART";
  doc["ip"] = WiFi.softAPIP().toString();
  doc["clients"] = WiFi.softAPgetStationNum();
  doc["storageStatus"] = storageReady ? "littlefs" : "volatile";
  respond(200, doc);
}
void handleHistory() {
  DynamicJsonDocument doc(8192);
  JsonArray samples = doc.createNestedArray("samples");
  for (uint8_t i = 0; i < historyCount; ++i) {
    uint8_t ix = (historyNext + HISTORY_SIZE - historyCount + i) % HISTORY_SIZE;
    JsonObject row = samples.createNestedObject();
    row["timestamp"] = history[ix].uptime; row["distance"] = history[ix].distance;
    row["fillPercentage"] = history[ix].fill; row["source"] = "ESP32_SENSOR";
  }
  JsonArray logs = doc.createNestedArray("collections");
  for (uint8_t i = 0; i < collectionCount; ++i) {
    uint8_t ix = (collectionNext + COLLECTION_SIZE - collectionCount + i) % COLLECTION_SIZE;
    JsonObject row = logs.createNestedObject();
    row["timestamp"] = collections[ix].uptime; row["before"] = collections[ix].before;
    if (collections[ix].after < 0) row["after"] = nullptr; else row["after"] = collections[ix].after;
    row["verified"] = collections[ix].verified;
  }
  respond(200, doc);
}
void putSettings(JsonDocument &doc) {
  JsonObject row = doc.createNestedObject("settings");
  row["emptyDistance"] = settings.emptyDistance; row["fullDistance"] = settings.fullDistance;
  row["nearThreshold"] = settings.nearThreshold; row["fullThreshold"] = settings.fullThreshold;
  row["alarmEnabled"] = settings.alarmEnabled; row["alarmPattern"] = settings.alarmPattern;
  row["alarmCooldown"] = settings.alarmCooldown;
}
void handleSettingsGet() { DynamicJsonDocument doc(512); putSettings(doc); respond(200, doc); }
void handleSettingsPost() {
  DynamicJsonDocument doc(512);
  if (!requestJson(doc)) return fail(400, "JSON tidak valid.");
  Settings candidate = settings;
  if (doc.containsKey("emptyDistance")) candidate.emptyDistance = doc["emptyDistance"];
  if (doc.containsKey("fullDistance")) candidate.fullDistance = doc["fullDistance"];
  if (doc.containsKey("nearThreshold")) candidate.nearThreshold = doc["nearThreshold"];
  if (doc.containsKey("fullThreshold")) candidate.fullThreshold = doc["fullThreshold"];
  if (doc.containsKey("alarmEnabled")) candidate.alarmEnabled = doc["alarmEnabled"];
  if (doc.containsKey("alarmCooldown")) candidate.alarmCooldown = doc["alarmCooldown"];
  if (doc.containsKey("alarmPattern")) {
    String pattern = doc["alarmPattern"].as<String>();
    if (pattern != "intermittent" && pattern != "double") return fail(400, "Pola alarm tidak dikenal.");
    strlcpy(candidate.alarmPattern, pattern.c_str(), sizeof(candidate.alarmPattern));
  }
  if (!isfinite(candidate.emptyDistance) || !isfinite(candidate.fullDistance) ||
      candidate.emptyDistance <= candidate.fullDistance || candidate.fullDistance < 2 ||
      candidate.emptyDistance > 400 || candidate.nearThreshold < 50 ||
      candidate.nearThreshold >= candidate.fullThreshold || candidate.fullThreshold > 100 ||
      candidate.alarmCooldown < 10 || candidate.alarmCooldown > 600)
    return fail(400, "Kalibrasi, batas kapasitas, atau cooldown tidak valid.");
  Settings previous = settings;
  settings = candidate;
  if (!saveSettings()) { settings = previous; return fail(507, "LittleFS tidak tersedia; konfigurasi tidak disimpan."); }
  DynamicJsonDocument result(64); result["ok"] = true; respond(200, result);
}
void handleSettingsReset() {
  Settings previous = settings;
  settings = Settings();
  if (!saveSettings()) { settings = previous; return fail(507, "LittleFS tidak tersedia; konfigurasi tidak direset."); }
  DynamicJsonDocument doc(512); putSettings(doc); respond(200, doc);
}
void handleAlarmEnable() {
  DynamicJsonDocument request(128);
  if (!requestJson(request) || !request["enabled"].is<bool>()) return fail(400, "enabled harus boolean.");
  bool previous = settings.alarmEnabled;
  settings.alarmEnabled = request["enabled"];
  if (!saveSettings()) { settings.alarmEnabled = previous; return fail(507, "LittleFS tidak tersedia; alarm tidak disimpan."); }
  if (!settings.alarmEnabled) noTone(BUZZER_PIN);
  DynamicJsonDocument result(64); result["ok"] = true; result["enabled"] = settings.alarmEnabled; respond(200, result);
}
void handleAlarmTest() {
  if (!settings.alarmEnabled) return fail(409, "Alarm dinonaktifkan.");
  buzzerTest = true; buzzerStep = 0; buzzerChanged = 0;
  DynamicJsonDocument result(96); result["ok"] = true; result["message"] = "Test buzzer dijadwalkan."; respond(202, result);
}
void handleEmpty() {
  if (!sensorValid || millis() - lastGoodRead > SENSOR_STALE_MS) return fail(409, "Sensor tidak tersedia; pengosongan tidak dicatat.");
  if (!storageReady) return fail(507, "LittleFS tidak tersedia; log pengosongan tidak dapat disimpan.");
  if (pendingCollection) return fail(409, "Pengosongan sebelumnya masih menunggu verifikasi sensor.");
  Collection &row = collections[collectionNext];
  row.uptime = millis() ? millis() : 1; row.before = lastFill; row.after = -1; row.verified = false;
  pendingCollection = row.uptime; collectionNext = (collectionNext + 1) % COLLECTION_SIZE;
  if (collectionCount < COLLECTION_SIZE) collectionCount++;
  if (!saveCollections()) {
    pendingCollection = 0;
    collectionNext = (collectionNext + COLLECTION_SIZE - 1) % COLLECTION_SIZE;
    if (collectionCount) collectionCount--;
    return fail(507, "Gagal menyimpan log pengosongan ke LittleFS.");
  }
  notify("collection", "Pengosongan dicatat; menunggu verifikasi sensor di bawah 15%.");
  DynamicJsonDocument result(192); result["ok"] = true; result["verified"] = false;
  result["before"] = row.before; result["message"] = "Menunggu verifikasi sensor."; respond(202, result);
}
void handlePiketGet() {
  DynamicJsonDocument doc(2048); JsonArray array = doc.createNestedArray("tasks");
  for (Task &task : tasks) {
    JsonObject row = array.createNestedObject(); row["id"] = task.id;
    row["title"] = task.title; row["done"] = task.done; row["updatedAt"] = task.updatedAt;
  }
  doc["note"] = piketNote; respond(200, doc);
}
void handlePiketPost() {
  DynamicJsonDocument request(384);
  if (!requestJson(request)) return fail(400, "JSON checklist tidak valid.");
  if (request.containsKey("note")) {
    String note = request["note"].as<String>();
    if (note.length() > 160) return fail(400, "Catatan maksimal 160 karakter.");
    String previous = piketNote;
    piketNote = note;
    if (!savePiket()) { piketNote = previous; return fail(507, "LittleFS tidak tersedia; catatan tidak disimpan."); }
    notify("piket", "Catatan kegiatan piket diperbarui.");
    DynamicJsonDocument result(64); result["ok"] = true; return respond(200, result);
  }
  const char *id = request["id"] | "";
  if (!request["done"].is<bool>()) return fail(400, "done harus boolean.");
  for (Task &task : tasks) if (strcmp(id, task.id) == 0) {
    bool previousDone = task.done;
    uint32_t previousUpdated = task.updatedAt;
    task.done = request["done"]; task.updatedAt = millis();
    if (!savePiket()) { task.done = previousDone; task.updatedAt = previousUpdated; return fail(507, "LittleFS tidak tersedia; checklist tidak disimpan."); }
    notify("piket", String(task.title) + (task.done ? " selesai." : " belum selesai."));
    DynamicJsonDocument result(64); result["ok"] = true; return respond(200, result);
  }
  fail(404, "Tugas tidak ditemukan.");
}
void handleNotificationsGet() {
  DynamicJsonDocument doc(4096); JsonArray array = doc.createNestedArray("items");
  for (uint8_t i = 0; i < noticeCount; ++i) {
    uint8_t ix = (noticeNext + NOTIFICATION_SIZE - noticeCount + i) % NOTIFICATION_SIZE;
    JsonObject row = array.createNestedObject();
    row["id"] = notices[ix].id; row["timestamp"] = notices[ix].uptime;
    row["type"] = notices[ix].type; row["title"] = notices[ix].type;
    row["message"] = notices[ix].message; row["read"] = notices[ix].read;
  }
  respond(200, doc);
}
void handleNotificationRead() {
  DynamicJsonDocument request(128);
  if (!requestJson(request) || !request["id"].is<uint32_t>()) return fail(400, "id notifikasi tidak valid.");
  uint32_t id = request["id"];
  for (uint8_t i = 0; i < noticeCount; ++i) {
    uint8_t ix = (noticeNext + NOTIFICATION_SIZE - noticeCount + i) % NOTIFICATION_SIZE;
    if (notices[ix].id == id) {
      notices[ix].read = true; DynamicJsonDocument result(64); result["ok"] = true; return respond(200, result);
    }
  }
  fail(404, "Notifikasi tidak ditemukan.");
}
String mimeType(const String &path) {
  if (path.endsWith(".html")) return "text/html";
  if (path.endsWith(".css")) return "text/css";
  if (path.endsWith(".js")) return "application/javascript";
  return "text/plain";
}
bool serveFile(String path) {
  if (path == "/") path = "/index.html";
  if (path.indexOf("..") >= 0 || !LittleFS.exists(path)) return false;
  File file = LittleFS.open(path, "r"); if (!file) return false;
  server.streamFile(file, mimeType(path)); file.close(); return true;
}
void registerRoutes() {
  server.on("/api/status", HTTP_GET, handleStatus);
  server.on("/api/sensor", HTTP_GET, handleSensor);
  server.on("/api/history", HTTP_GET, handleHistory);
  server.on("/api/settings", HTTP_GET, handleSettingsGet);
  server.on("/api/settings", HTTP_POST, handleSettingsPost);
  server.on("/api/settings/reset", HTTP_POST, handleSettingsReset);
  server.on("/api/alarm/test", HTTP_POST, handleAlarmTest);
  server.on("/api/alarm/enable", HTTP_POST, handleAlarmEnable);
  server.on("/api/trash/empty", HTTP_POST, handleEmpty);
  server.on("/api/piket", HTTP_GET, handlePiketGet);
  server.on("/api/piket", HTTP_POST, handlePiketPost);
  server.on("/api/notifications", HTTP_GET, handleNotificationsGet);
  server.on("/api/notifications/read", HTTP_POST, handleNotificationRead);
  server.onNotFound([]() {
    if (server.method() == HTTP_GET && serveFile(server.uri())) return;
    fail(404, "Route atau file tidak ditemukan.");
  });
}
void runBuzzer() {
  if (!settings.alarmEnabled) { noTone(BUZZER_PIN); buzzerActive = false; return; }
  uint32_t now = millis();
  if (buzzerTest) {
    if (now - buzzerChanged < 150) return;
    buzzerChanged = now;
    if (buzzerStep % 2 == 0) tone(BUZZER_PIN, 2200); else noTone(BUZZER_PIN);
    if (++buzzerStep >= 4) { buzzerTest = false; buzzerStep = 0; noTone(BUZZER_PIN); }
    return;
  }
  bool fresh = sensorValid && now - lastGoodRead <= SENSOR_STALE_MS;
  if (!fresh) { noTone(BUZZER_PIN); buzzerActive = false; return; }
  if (lastFill < (settings.nearThreshold > 5 ? settings.nearThreshold - 5 : 0)) alarmLatched = false;
  if (lastFill < settings.nearThreshold ||
      (alarmLatched && now - lastAlarm < static_cast<uint32_t>(settings.alarmCooldown) * 1000UL)) {
    noTone(BUZZER_PIN); buzzerActive = false; return;
  }
  if (!buzzerActive) {
    buzzerActive = true; alarmLatched = true; lastAlarm = now;
    buzzerStep = 0; buzzerChanged = 0;
  }
  uint8_t steps = (lastFill >= settings.fullThreshold || strcmp(settings.alarmPattern, "double") == 0) ? 4 : 2;
  if (now - buzzerChanged < 220) return;
  buzzerChanged = now;
  if (buzzerStep % 2 == 0) tone(BUZZER_PIN, lastFill >= settings.fullThreshold ? 2500 : 1850);
  else noTone(BUZZER_PIN);
  if (++buzzerStep >= steps) { noTone(BUZZER_PIN); buzzerActive = false; }
}

void publishSupabase() {
  if (WiFi.status() != WL_CONNECTED || !sensorValid ||
      millis() - lastGoodRead > SENSOR_STALE_MS) return;
  if (strlen(SUPABASE_URL) == 0 || strlen(SUPABASE_ANON_KEY) == 0 ||
      strlen(SUPABASE_DEVICE_TOKEN) < 32 || strlen(SUPABASE_CA_CERT) == 0) {
    Serial.println("Supabase belum siap: lengkapi secrets.h termasuk TLS CA certificate.");
    return;
  }
  if (time(nullptr) < 1700000000) {
    static uint32_t lastTimeWarning = 0;
    if (millis() - lastTimeWarning >= 15000) {
      lastTimeWarning = millis();
      Serial.println("Menunggu sinkronisasi waktu NTP sebelum koneksi TLS Supabase.");
    }
    return;
  }
  WiFiClientSecure secure;
  secure.setCACert(SUPABASE_CA_CERT);
  HTTPClient http;
  String url = String(SUPABASE_URL);
  while (url.endsWith("/")) url.remove(url.length() - 1);
  url += "/rest/v1/rpc/publish_sensor_reading";
  if (!http.begin(secure, url)) return;
  http.setTimeout(5000);
  http.addHeader("apikey", SUPABASE_ANON_KEY);
  http.addHeader("Authorization", "Bearer " + String(SUPABASE_ANON_KEY));
  http.addHeader("Content-Type", "application/json");
  DynamicJsonDocument doc(384);
  doc["p_device_token"] = SUPABASE_DEVICE_TOKEN;
  doc["p_distance_cm"] = distanceCm;
  doc["p_fill_percent"] = lastFill;
  doc["p_device_uptime_seconds"] = millis() / 1000;
  doc["p_rssi"] = WiFi.RSSI();
  String payload;
  serializeJson(doc, payload);
  int code = http.POST(payload);
  if (code < 200 || code >= 300) {
    Serial.printf("Publikasi Supabase gagal: HTTP %d\n", code);
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT); pinMode(ECHO_PIN, INPUT); pinMode(BUZZER_PIN, OUTPUT); noTone(BUZZER_PIN);
  // HC-SR04 ECHO is 5V: ECHO--1kOhm--GPIO5; GPIO5--2kOhm--GND (required divider).
  storageReady = LittleFS.begin(false);
  if (storageReady) { loadSettings(); loadCollections(); loadPiket(); }
  else Serial.println("LittleFS gagal; konfigurasi default hanya di RAM.");
  WiFi.mode(WIFI_AP_STA); WiFi.setSleep(false); WiFi.setTxPower(WIFI_POWER_8_5dBm);
  if (!WiFi.softAP(AP_SSID, nullptr, 6, false, 4)) Serial.println("Gagal memulai AP.");
  if (strlen(WIFI_SSID) > 0) {
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
    Serial.printf("Menghubungkan ke hotspot: %s\n", WIFI_SSID);
  } else {
    Serial.println("secrets.h belum diisi; koneksi Supabase ditunda.");
  }
  Serial.printf("Wi-Fi: %s | Dashboard: http://%s\n", AP_SSID, WiFi.softAPIP().toString().c_str());
  registerRoutes(); server.begin();
}
void loop() {
  server.handleClient();
  uint32_t now = millis();
  if (strlen(WIFI_SSID) > 0 && WiFi.status() != WL_CONNECTED &&
      now - lastCloudConnect >= 10000) {
    lastCloudConnect = now;
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
  if (WiFi.status() == WL_CONNECTED && now - lastCloudWrite >= 2000) {
    lastCloudWrite = now;
    publishSupabase();
  }
  if (now - lastRead >= READ_INTERVAL_MS) {
    lastRead = now;
    takeSample();
  }
  if (sensorValid && now - lastGoodRead > SENSOR_STALE_MS) {
    sensorValid = false; noTone(BUZZER_PIN);
    notify("sensor_error", "Pembacaan HC-SR04 kedaluwarsa.");
  }
  runBuzzer();
  delay(2);
}
