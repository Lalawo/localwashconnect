'use strict';
// Bảng thanh ghi chuẩn Washconnect (xem docs/BANG-THANH-GHI-PLC.md). Phải khớp với core/RegisterDriver.java.
// Holding Register (kiosk ghi): 40001.. => offset 0..
// Input Register (kiosk đọc):   30001.. => offset 0..

// 40001 CMD. Lệnh 4 bật hoặc tắt một chức năng của khoang tự rửa (40002 = mã chức năng, 0 là tắt hết; 40003 = số giây tối đa).
const CMD = Object.freeze({ NONE: 0, START: 1, SOFT_STOP: 2, RESET_FAULT: 3, SET_FUNCTION: 4 });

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

const HR = Object.freeze({
  CMD: 0,              // 40001
  PROGRAM_ID: 1,       // 40002 mã chương trình; với lệnh 4 là mã chức năng
  OPTIONS: 2,          // 40003 bit tùy chọn; với lệnh 4 là số giây tối đa
  SESSION_SEQ: 3,      // 40004
  HEARTBEAT_KIOSK: 4,  // 40005
  CASH_ENABLE: 5,      // 40006 1 = mở khe nhận tiền giấy, 0 = khóa
  PLAN_COUNT: 10,      // 40011 số công đoạn của kế hoạch (0 = dùng chương trình có sẵn của máy)
  PLAN: 11,            // 40012.. từng cặp (mã chức năng, số giây)
});
const HR_COUNT = 40;
const PLAN_MAX = 12;

const IR = Object.freeze({
  STATE: 0,            // 30001
  STEP: 1,             // 30002 thứ tự công đoạn đang chạy (1, 2, 3...)
  REMAINING_S: 2,      // 30003
  POSITION: 3,         // 30004
  ERROR_CODE: 4,       // 30005
  ACK_SEQ: 5,          // 30006
  HEARTBEAT_PLC: 6,    // 30007
  ACTIVE_FUNCTION: 7,  // 30008 chức năng tự rửa đang bật (0 = không)
  FUNCTION_LEFT_S: 8,  // 30009 số giây còn lại trước khi PLC tự tắt chức năng
  WASH_COUNTER: 9,     // 30010
  CASH_PULSES: 10,     // 30011 bộ đếm xung của máy nhận tiền giấy (đếm vòng 0..65535)
});
const IR_COUNT = 13;

// Mã chức năng (dùng ở 40002 với lệnh 4, ở kế hoạch 40012.., và ở 30008). Giống core/Functions.java.
const FUNCTIONS = Object.freeze({ 1: 'WATER', 2: 'FOAM', 3: 'BRUSH', 4: 'WAX', 5: 'DRY', 6: 'UNDERBODY', 7: 'VACUUM', 8: 'AIR' });
const FUNCTION_TEXT = Object.freeze({
  WATER: 'nước', FOAM: 'xà phòng', BRUSH: 'chổi', WAX: 'phủ bóng', DRY: 'sấy', UNDERBODY: 'rửa gầm', VACUUM: 'hút bụi', AIR: 'khí nén',
});

module.exports = { CMD, MACHINE_STATE, MACHINE_STATE_NAME, POSITION, HR, HR_COUNT, PLAN_MAX, IR, IR_COUNT, FUNCTIONS, FUNCTION_TEXT };
