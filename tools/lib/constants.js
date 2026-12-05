'use strict';
// Bảng thanh ghi chuẩn Washconnect (xem docs/BANG-THANH-GHI-PLC.md).
// Holding Register (kiosk ghi): 40001.. => offset 0..
// Input Register (kiosk đọc):   30001.. => offset 0..

const CMD = Object.freeze({ NONE: 0, START: 1, SOFT_STOP: 2, RESET_FAULT: 3 });

const MACHINE_STATE = Object.freeze({
  READY: 0,
  WAITING_POSITION: 1,
  WASHING: 2,
  DONE: 3,
  FAULT: 4,
  MAINTENANCE: 5,
  ESTOP: 6,
});

const MACHINE_STATE_NAME = Object.freeze(
  Object.fromEntries(Object.entries(MACHINE_STATE).map(([k, v]) => [v, k.toLowerCase()]))
);

const POSITION = Object.freeze({ NONE: 0, FORWARD: 1, STOP_OK: 2, BACK: 3 });

const HR = Object.freeze({ CMD: 0, PROGRAM_ID: 1, OPTIONS: 2, SESSION_SEQ: 3, HEARTBEAT_KIOSK: 4 });
const IR = Object.freeze({
  STATE: 0, STEP: 1, REMAINING_S: 2, POSITION: 3, ERROR_CODE: 4, ACK_SEQ: 5, HEARTBEAT_PLC: 6,
  COUNTERS: 9, // 30010.. : lượt rửa, lít nước (x10), hóa chất (x10 ml), giờ chạy
});
const IR_COUNT = 13;

// Tên bước rửa mặc định (PLC báo STEP). Có thể ghi đè bằng cấu hình gói từ máy chủ.
const DEFAULT_STEPS = Object.freeze({
  1: 'Xịt nước áp lực',
  2: 'Phun bọt',
  3: 'Chà rửa',
  4: 'Xả sạch',
  5: 'Phủ wax',
  6: 'Sấy khô',
});

module.exports = { CMD, MACHINE_STATE, MACHINE_STATE_NAME, POSITION, HR, IR, IR_COUNT, DEFAULT_STEPS };
