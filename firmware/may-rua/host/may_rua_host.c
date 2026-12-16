/*
 * Chạy lõi chương trình máy rửa (MayRua/wash_core.c) trên máy tính, nói Modbus TCP như ESP32 thật.
 * Dùng để kiểm thử (tools/test/plc-firmware.test.js) và để thử kiosk với đúng chương trình sẽ nạp vào máy.
 *
 *   make -C firmware/may-rua/host
 *   firmware/may-rua/host/may_rua_host 5020 --realtime
 *
 * Có mô hình cổng chạy dọc ray đơn giản: cổng chạy hết ray trong 6 giây, công tắc gốc/cuối tự báo.
 * Gõ lệnh vào stdin, mỗi lệnh trả một dòng:
 *   t <ms>                 cho thời gian trôi (chỉ khi không --realtime)
 *   set <ngõ vào> <0|1>    estop_ok thermal_ok car_present car_stop_ok car_too_far water_ok reset_btn maint_sw cash_pulse
 *                          gantry_home gantry_end (đặt tay thì tắt mô hình cổng)
 *   car <none|forward|stop|far>   đặt nhanh 3 cảm biến xe
 *   cfg self <0|1>         cho phép lệnh 4 (khoang tự rửa)
 *   cfg mask <số>          chức năng máy có (bit theo mã chức năng)
 *   out                    in ngõ ra dạng JSON
 */
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#include "../MayRua/modbus_tcp.h"
#include "../MayRua/wash_core.h"

#define MAX_CLIENTS 4
#define TICK_MS 10
#define TRAVEL_MS 6000

static wc_machine M;
static wc_inputs IN;
static int plant = 1;
static int gantry_pos_ms = 0; /* 0 = gốc, TRAVEL_MS = cuối ray */

static struct { int fd; uint8_t buf[MB_ADU_MAX * 2]; size_t have; } clients[MAX_CLIENTS];

static void plant_step(uint32_t dt) {
  if (!plant) return;
  if (M.out.gantry_fwd) gantry_pos_ms += (int)dt;
  if (M.out.gantry_rev) gantry_pos_ms -= (int)dt;
  if (gantry_pos_ms < 0) gantry_pos_ms = 0;
  if (gantry_pos_ms > TRAVEL_MS) gantry_pos_ms = TRAVEL_MS;
  IN.gantry_home = gantry_pos_ms == 0;
  IN.gantry_end = gantry_pos_ms == TRAVEL_MS;
}

static void tick(uint32_t dt) {
  plant_step(dt);
  wc_tick(&M, &IN, dt);
}

static bool *input_named(const char *n) {
#define F(x) if (!strcmp(n, #x)) return &IN.x;
  F(estop_ok) F(thermal_ok) F(car_present) F(car_stop_ok) F(car_too_far) F(gantry_home) F(gantry_end)
  F(water_ok) F(reset_btn) F(maint_sw) F(cash_pulse)
#undef F
  return NULL;
}

static void print_outputs(void) {
  const wc_outputs *o = &M.out;
  printf("{\"gantry_fwd\":%d,\"gantry_rev\":%d,\"brushes\":%d,\"pump\":%d,\"foam\":%d,\"wax\":%d,\"underbody\":%d,"
         "\"dryer\":%d,\"lamp_green\":%d,\"lamp_yellow\":%d,\"lamp_red\":%d,\"cash_enable\":%d,\"gantry_pos_ms\":%d}\n",
         o->gantry_fwd, o->gantry_rev, o->brushes, o->pump, o->foam, o->wax, o->underbody, o->dryer, o->lamp_green,
         o->lamp_yellow, o->lamp_red, o->cash_enable, gantry_pos_ms);
}

static void handle_line(char *line, int realtime) {
  char a[32] = "", b[32] = "", c[32] = "";
  int n = sscanf(line, "%31s %31s %31s", a, b, c);
  if (n < 1) return;
  if (!strcmp(a, "t") && n >= 2 && !realtime) {
    long ms = atol(b);
    for (long t = 0; t < ms; t += TICK_MS) tick(TICK_MS);
    puts("ok");
  } else if (!strcmp(a, "set") && n == 3 && input_named(b)) {
    *input_named(b) = atoi(c) != 0;
    if (!strcmp(b, "gantry_home") || !strcmp(b, "gantry_end")) plant = 0;
    puts("ok");
  } else if (!strcmp(a, "car") && n == 2) {
    IN.car_present = strcmp(b, "none") != 0;
    IN.car_stop_ok = !strcmp(b, "stop");
    IN.car_too_far = !strcmp(b, "far");
    puts("ok");
  } else if (!strcmp(a, "cfg") && n == 3 && !strcmp(b, "self")) {
    M.cfg.self_bay_enabled = atoi(c) != 0;
    puts("ok");
  } else if (!strcmp(a, "cfg") && n == 3 && !strcmp(b, "mask")) {
    M.cfg.fn_mask = (uint16_t)strtol(c, NULL, 0);
    puts("ok");
  } else if (!strcmp(a, "out")) {
    print_outputs();
  } else {
    puts("err");
  }
  fflush(stdout);
}

static uint64_t now_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (uint64_t)ts.tv_sec * 1000u + (uint64_t)ts.tv_nsec / 1000000u;
}

int main(int argc, char **argv) {
  int port = argc > 1 ? atoi(argv[1]) : 5020;
  int realtime = argc > 2 && !strcmp(argv[2], "--realtime");
  for (int i = 0; i < MAX_CLIENTS; i++) clients[i].fd = -1;

  memset(&IN, 0, sizeof(IN));
  IN.estop_ok = IN.thermal_ok = IN.gantry_home = IN.water_ok = true;
  wc_config cfg;
  wc_default_config(&cfg);
  wc_init(&M, &cfg, &IN, 0, 0);

  int lfd = socket(AF_INET, SOCK_STREAM, 0);
  int one = 1;
  setsockopt(lfd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
  struct sockaddr_in addr = {0};
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(realtime ? INADDR_ANY : INADDR_LOOPBACK);
  addr.sin_port = htons((uint16_t)port);
  if (bind(lfd, (struct sockaddr *)&addr, sizeof(addr)) < 0 || listen(lfd, 4) < 0) { perror("listen"); return 1; }
  socklen_t alen = sizeof(addr);
  getsockname(lfd, (struct sockaddr *)&addr, &alen);
  printf("listening %d\n", ntohs(addr.sin_port));
  fflush(stdout);

  char line[256];
  size_t line_len = 0;
  uint64_t last = now_ms();
  for (;;) {
    struct pollfd pf[2 + MAX_CLIENTS];
    int np = 0;
    pf[np++] = (struct pollfd){.fd = 0, .events = POLLIN};
    pf[np++] = (struct pollfd){.fd = lfd, .events = POLLIN};
    for (int i = 0; i < MAX_CLIENTS; i++) pf[np++] = (struct pollfd){.fd = clients[i].fd, .events = POLLIN};
    poll(pf, (nfds_t)np, realtime ? TICK_MS : 1000);

    if (realtime) {
      uint64_t t = now_ms();
      while (t - last >= TICK_MS) { tick(TICK_MS); last += TICK_MS; }
    }
    if (pf[0].revents & (POLLIN | POLLHUP)) {
      char ch;
      ssize_t r = read(0, &ch, 1);
      if (r <= 0) return 0; /* stdin đóng: thoát */
      if (ch == '\n') { line[line_len] = 0; handle_line(line, realtime); line_len = 0; }
      else if (line_len < sizeof(line) - 1) line[line_len++] = ch;
    }
    if (pf[1].revents & POLLIN) {
      int fd = accept(lfd, NULL, NULL);
      int slot = -1;
      for (int i = 0; i < MAX_CLIENTS; i++) if (clients[i].fd < 0) { slot = i; break; }
      if (slot < 0) close(fd);
      else { setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one)); clients[slot].fd = fd; clients[slot].have = 0; }
    }
    for (int i = 0; i < MAX_CLIENTS; i++) {
      if (clients[i].fd < 0 || !(pf[2 + i].revents & (POLLIN | POLLHUP | POLLERR))) continue;
      ssize_t r = read(clients[i].fd, clients[i].buf + clients[i].have, sizeof(clients[i].buf) - clients[i].have);
      if (r <= 0) { close(clients[i].fd); clients[i].fd = -1; continue; }
      clients[i].have += (size_t)r;
      for (;;) {
        size_t need = mb_frame_len(clients[i].buf, clients[i].have);
        if (need == 0 || clients[i].have < need) break;
        if (need > MB_ADU_MAX) { close(clients[i].fd); clients[i].fd = -1; break; }
        uint8_t resp[MB_ADU_MAX];
        size_t n = mb_handle(&M, clients[i].buf, need, resp);
        if (n && write(clients[i].fd, resp, n) < 0) { /* client đã đóng */ }
        memmove(clients[i].buf, clients[i].buf + need, clients[i].have - need);
        clients[i].have -= need;
      }
    }
  }
}
