/*
 * Bộ điều khiển máy rửa tự động trên ESP32, nói Modbus TCP với kiosk (bảng thanh ghi docs/BANG-THANH-GHI-PLC.md).
 * Dùng khi bo PLC hiện có không có cổng Ethernet / Modbus TCP. Xem firmware/may-rua/README.md.
 *
 * Phần cứng giả định (đổi ở mục CẤU HÌNH bên dưới):
 *   - ESP32 DevKit (ESP32-WROOM-32), Arduino core for ESP32
 *   - Module Ethernet W5500 qua SPI: SCK 18, MISO 19, MOSI 23, CS 5   (thư viện "Ethernet" 2.x của Arduino)
 *   - 11 ngõ vào 24V qua module cách ly quang (opto) vào GPIO
 *   - 12 ngõ ra qua MCP23017 (I2C: SDA 21, SCL 22, địa chỉ 0x20) kéo module relay 24V/12V,
 *     relay đó đóng cuộn hút contactor CHINT / relay trung gian trong tủ
 *
 * Chép cả thư mục MayRua (gồm wash_core.c/.h, modbus_tcp.c/.h) rồi mở MayRua.ino bằng Arduino IDE.
 */
#include <Arduino.h>
#include <Ethernet.h>
#include <Preferences.h>
#include <SPI.h>
#include <Wire.h>
#include <esp_task_wdt.h>

extern "C" {
#include "modbus_tcp.h"
#include "wash_core.h"
}

// ===================== CẤU HÌNH =====================
static byte MAC[] = {0x02, 0x57, 0x43, 0x00, 0x00, 0x01};  // đổi byte cuối nếu có nhiều máy trong một mạng
static IPAddress IP(192, 168, 1, 50);                         // IP tĩnh của máy rửa; nhập IP này vào kiosk
static IPAddress GATEWAY(192, 168, 1, 1);
static IPAddress SUBNET(255, 255, 255, 0);
static const int PIN_W5500_CS = 5;

// Module opto thường kéo chân về 0 khi có 24V: đặt true. Ngõ vào cảm biến PNP nối thẳng (qua phân áp) thì false.
static const bool INPUT_ACTIVE_LOW = true;
// Module relay kích mức thấp (đa số module relay bán sẵn): true.
static const bool RELAY_ACTIVE_LOW = true;
static const uint8_t MCP_ADDR = 0x20;

// Chân GPIO của 11 ngõ vào. GPIO 34, 35, 36, 39 chỉ là ngõ vào, không có điện trở kéo lên trong: module opto phải có kéo lên.
enum { I_ESTOP_OK, I_THERMAL_OK, I_CAR_PRESENT, I_CAR_STOP_OK, I_CAR_TOO_FAR, I_GANTRY_HOME, I_GANTRY_END,
       I_WATER_OK, I_RESET_BTN, I_MAINT_SW, I_CASH_PULSE, I_COUNT };
static const int INPUT_PINS[I_COUNT] = {
  34,  // X0 dừng khẩn bình thường (tiếp điểm phụ rơ le an toàn, NO khi an toàn)
  35,  // X1 chuỗi rơ le nhiệt bình thường (các tiếp điểm 95-96 nối tiếp)
  36,  // X2 có xe trong khoang
  39,  // X3 xe đúng vị trí dừng
  4,   // X4 xe quá vạch dừng
  13,  // X5 công tắc hành trình gốc
  14,  // X6 công tắc hành trình cuối ray
  16,  // X7 có áp nước (không lắp thì nối cầu)
  17,  // X8 nút reset lỗi
  25,  // X9 công tắc bảo trì
  26,  // X10 xung máy nhận tiền giấy
};

// Thứ tự bit trên MCP23017 (GPA0..GPA7 = 0..7, GPB0..GPB3 = 8..11)
enum { Q_GANTRY_FWD, Q_GANTRY_REV, Q_BRUSHES, Q_PUMP, Q_FOAM, Q_WAX, Q_UNDERBODY, Q_DRYER,
       Q_LAMP_GREEN, Q_LAMP_YELLOW, Q_LAMP_RED, Q_CASH_ENABLE };

static const uint32_t TICK_MS = 10;
static const int MAX_CLIENTS = 2;
// =====================================================

static wc_machine M;
static EthernetServer server(502);
static EthernetClient clients[MAX_CLIENTS];
static uint8_t rxbuf[MAX_CLIENTS][MB_ADU_MAX * 2];
static size_t rxhave[MAX_CLIENTS];
static Preferences prefs;
static uint16_t savedWash, savedCash;
static uint16_t lastOutWord = 0xFFFF;
static uint32_t lastTick;

static void mcpWrite(uint8_t reg, uint8_t a, uint8_t b) {
  Wire.beginTransmission(MCP_ADDR);
  Wire.write(reg);
  Wire.write(a);
  Wire.write(b);
  Wire.endTransmission();
}

static void writeOutputs(const wc_outputs &o) {
  uint16_t w = 0;
  w |= (uint16_t)o.gantry_fwd << Q_GANTRY_FWD;
  w |= (uint16_t)o.gantry_rev << Q_GANTRY_REV;
  w |= (uint16_t)o.brushes << Q_BRUSHES;
  w |= (uint16_t)o.pump << Q_PUMP;
  w |= (uint16_t)o.foam << Q_FOAM;
  w |= (uint16_t)o.wax << Q_WAX;
  w |= (uint16_t)o.underbody << Q_UNDERBODY;
  w |= (uint16_t)o.dryer << Q_DRYER;
  w |= (uint16_t)o.lamp_green << Q_LAMP_GREEN;
  w |= (uint16_t)o.lamp_yellow << Q_LAMP_YELLOW;
  w |= (uint16_t)o.lamp_red << Q_LAMP_RED;
  w |= (uint16_t)o.cash_enable << Q_CASH_ENABLE;
  if (RELAY_ACTIVE_LOW) w = ~w;
  if (w == lastOutWord) return;
  mcpWrite(0x14, w & 0xFF, w >> 8);  // OLATA, OLATB
  lastOutWord = w;
}

static void allOutputsOff() {
  uint16_t off = RELAY_ACTIVE_LOW ? 0xFFFF : 0x0000;
  mcpWrite(0x14, off & 0xFF, off >> 8);  // đặt mức chốt trước...
  mcpWrite(0x00, 0x00, 0x00);            // ...rồi mới chuyển IODIRA/B sang ngõ ra: không giật relay lúc khởi động
  lastOutWord = off;
}

static void readInputs(wc_inputs &in) {
  bool v[I_COUNT];
  for (int i = 0; i < I_COUNT; i++) v[i] = (digitalRead(INPUT_PINS[i]) == HIGH) != INPUT_ACTIVE_LOW;
  in.estop_ok = v[I_ESTOP_OK];
  in.thermal_ok = v[I_THERMAL_OK];
  in.car_present = v[I_CAR_PRESENT];
  in.car_stop_ok = v[I_CAR_STOP_OK];
  in.car_too_far = v[I_CAR_TOO_FAR];
  in.gantry_home = v[I_GANTRY_HOME];
  in.gantry_end = v[I_GANTRY_END];
  in.water_ok = v[I_WATER_OK];
  in.reset_btn = v[I_RESET_BTN];
  in.maint_sw = v[I_MAINT_SW];
  in.cash_pulse = v[I_CASH_PULSE];
}

static void startWatchdog() {
  // Chương trình treo quá 2 giây thì ESP32 tự khởi động lại; lúc khởi động mọi relay nhả.
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  esp_task_wdt_config_t cfg = {};
  cfg.timeout_ms = 2000;
  cfg.trigger_panic = true;
  if (esp_task_wdt_init(&cfg) != ESP_OK) esp_task_wdt_reconfigure(&cfg);
#else
  esp_task_wdt_init(2, true);
#endif
  esp_task_wdt_add(NULL);
}

static void serveModbus() {
  EthernetClient c = server.accept();
  if (c) {
    int slot = -1;
    for (int i = 0; i < MAX_CLIENTS; i++) if (!clients[i].connected()) { slot = i; break; }
    if (slot < 0) c.stop();
    else { clients[slot].stop(); clients[slot] = c; rxhave[slot] = 0; }
  }
  for (int i = 0; i < MAX_CLIENTS; i++) {
    EthernetClient &cl = clients[i];
    if (!cl.connected()) continue;
    while (cl.available() && rxhave[i] < sizeof(rxbuf[i])) rxbuf[i][rxhave[i]++] = (uint8_t)cl.read();
    for (;;) {
      size_t need = mb_frame_len(rxbuf[i], rxhave[i]);
      if (need == 0 || rxhave[i] < need) break;
      if (need > MB_ADU_MAX) { cl.stop(); rxhave[i] = 0; break; }
      uint8_t resp[MB_ADU_MAX];
      size_t n = mb_handle(&M, rxbuf[i], need, resp);
      if (n) cl.write(resp, n);
      memmove(rxbuf[i], rxbuf[i] + need, rxhave[i] - need);
      rxhave[i] -= need;
    }
  }
}

static void persistCounters() {
  // Bộ đếm lượt rửa và xung tiền giữ được khi mất điện (kiosk dùng để đối soát).
  if (M.ir[IR_WASH_COUNTER] != savedWash) { savedWash = M.ir[IR_WASH_COUNTER]; prefs.putUShort("wash", savedWash); }
  if (M.ir[IR_CASH_PULSES] != savedCash) { savedCash = M.ir[IR_CASH_PULSES]; prefs.putUShort("cash", savedCash); }
}

void setup() {
  Wire.begin(21, 22);
  Wire.setClock(400000);
  allOutputsOff();
  for (int i = 0; i < I_COUNT; i++) pinMode(INPUT_PINS[i], INPUT);

  prefs.begin("mayrua", false);
  savedWash = prefs.getUShort("wash", 0);
  savedCash = prefs.getUShort("cash", 0);

  wc_config cfg;
  wc_default_config(&cfg);
  // Máy có quạt sấy ở R4 thì mở dòng dưới. Cho phép khoang tự rửa dùng bơm/van của máy này thì mở dòng sau.
  // cfg.fn_mask |= WC_FN_BIT(FN_DRY);
  // cfg.self_bay_enabled = true;
  wc_inputs in;
  readInputs(in);
  wc_init(&M, &cfg, &in, savedWash, savedCash);
  writeOutputs(M.out);

  Ethernet.init(PIN_W5500_CS);
  Ethernet.begin(MAC, IP, GATEWAY, GATEWAY, SUBNET);
  server.begin();
  startWatchdog();
  lastTick = millis();
}

void loop() {
  esp_task_wdt_reset();
  serveModbus();
  uint32_t now = millis();
  if (now - lastTick >= TICK_MS) {
    uint32_t dt = now - lastTick;
    lastTick = now;
    wc_inputs in;
    readInputs(in);
    wc_tick(&M, &in, dt);
    writeOutputs(M.out);
    persistCounters();
  }
}
