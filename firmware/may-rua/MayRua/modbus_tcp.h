/*
 * Xử lý một khung Modbus TCP (MBAP + PDU) cho bảng thanh ghi của wash_core.
 * Hỗ trợ FC03 (đọc holding), FC04 (đọc input), FC06 (ghi một holding), FC16 (ghi nhiều holding).
 * Không đụng tới socket: sketch ESP32 và bản chạy trên máy tính tự đọc/ghi mạng rồi gọi hàm này.
 */
#ifndef MODBUS_TCP_H
#define MODBUS_TCP_H

#include <stddef.h>
#include "wash_core.h"

#ifdef __cplusplus
extern "C" {
#endif

#define MB_ADU_MAX 260

/* Độ dài khung đầy đủ khi đã có ít nhất 6 byte đầu, 0 nếu chưa đủ để biết. */
size_t mb_frame_len(const uint8_t *buf, size_t have);
/* req: một khung đầy đủ. Ghi phản hồi vào resp (>= MB_ADU_MAX byte), trả về số byte phản hồi (0 = bỏ qua). */
size_t mb_handle(wc_machine *m, const uint8_t *req, size_t len, uint8_t *resp);

#ifdef __cplusplus
}
#endif
#endif
