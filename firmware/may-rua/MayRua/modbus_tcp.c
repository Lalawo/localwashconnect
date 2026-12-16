#include "modbus_tcp.h"

static uint16_t be16(const uint8_t *p) { return (uint16_t)((p[0] << 8) | p[1]); }
static void put16(uint8_t *p, uint16_t v) { p[0] = (uint8_t)(v >> 8); p[1] = (uint8_t)v; }

size_t mb_frame_len(const uint8_t *buf, size_t have) {
  if (have < 6) return 0;
  return 6u + be16(buf + 4);
}

static size_t reply(uint8_t *resp, const uint8_t *req, size_t pdu_len) {
  resp[0] = req[0]; resp[1] = req[1]; /* transaction id */
  resp[2] = 0; resp[3] = 0;           /* protocol id */
  put16(resp + 4, (uint16_t)(pdu_len + 1));
  resp[6] = req[6];                   /* unit id */
  return 7 + pdu_len;
}

static size_t exception(uint8_t *resp, const uint8_t *req, uint8_t code) {
  resp[7] = (uint8_t)(req[7] | 0x80);
  resp[8] = code;
  return reply(resp, req, 2);
}

size_t mb_handle(wc_machine *m, const uint8_t *req, size_t len, uint8_t *resp) {
  if (len < 8 || len > MB_ADU_MAX || be16(req + 2) != 0) return 0;
  const uint8_t *pdu = req + 7;
  size_t pdu_len = len - 7;
  uint8_t fc = pdu[0];
  if ((fc == 3 || fc == 4) && pdu_len >= 5) {
    uint16_t start = be16(pdu + 1), count = be16(pdu + 3);
    const uint16_t *regs = fc == 3 ? m->hr : m->ir;
    uint16_t size = fc == 3 ? WC_HR_COUNT : WC_IR_COUNT;
    if (count < 1 || count > 125) return exception(resp, req, 3);
    if ((uint32_t)start + count > size) return exception(resp, req, 2);
    resp[7] = fc;
    resp[8] = (uint8_t)(count * 2);
    for (uint16_t i = 0; i < count; i++) put16(resp + 9 + 2 * i, regs[start + i]);
    return reply(resp, req, 2 + count * 2u);
  }
  if (fc == 6 && pdu_len >= 5) {
    uint16_t addr = be16(pdu + 1);
    if (addr >= WC_HR_COUNT) return exception(resp, req, 2);
    m->hr[addr] = be16(pdu + 3);
    wc_on_write(m);
    for (int i = 0; i < 5; i++) resp[7 + i] = pdu[i];
    return reply(resp, req, 5);
  }
  if (fc == 16 && pdu_len >= 6) {
    uint16_t start = be16(pdu + 1), count = be16(pdu + 3);
    uint8_t bytes = pdu[5];
    if (count < 1 || count > 123 || bytes != count * 2 || pdu_len < 6u + bytes) return exception(resp, req, 3);
    if ((uint32_t)start + count > WC_HR_COUNT) return exception(resp, req, 2);
    for (uint16_t i = 0; i < count; i++) m->hr[start + i] = be16(pdu + 6 + 2 * i);
    wc_on_write(m);
    for (int i = 0; i < 5; i++) resp[7 + i] = pdu[i];
    return reply(resp, req, 5);
  }
  return exception(resp, req, 1);
}
