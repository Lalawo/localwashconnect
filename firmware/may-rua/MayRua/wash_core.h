/*
 * Lõi chương trình máy rửa tự động (cổng chạy dọc xe, 2 chổi đứng) theo bảng thanh ghi
 * docs/BANG-THANH-GHI-PLC.md. Viết bằng C thuần, không phụ thuộc phần cứng:
 *   - sketch ESP32 (MayRua.ino) gọi wc_tick() mỗi 10 ms với ngõ vào đọc từ chân, rồi xuất wc_outputs ra relay;
 *   - bản chạy trên máy tính (host/) dùng đúng lõi này để kiểm thử qua Modbus TCP.
 * Bản Structured Text cho PLC (st/MayRua.st) làm theo cùng máy trạng thái, cùng mã lỗi.
 *
 * AN TOÀN: lõi này chỉ là lớp điều khiển. Nút dừng khẩn phải cắt cứng nguồn cuộn hút contactor qua rơ le an toàn,
 * công tắc hành trình cuối phải cắt cứng contactor chạy tới / chạy lùi, và hai contactor tới/lùi phải khóa chéo
 * bằng tiếp điểm thường đóng. Lõi chỉ giám sát các mạch đó để báo lỗi và dừng chu trình cho gọn.
 */
#ifndef WASH_CORE_H
#define WASH_CORE_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ===== Bảng thanh ghi (offset tính từ 0: 40001 -> hr[0], 30001 -> ir[0]) ===== */
#define WC_HR_COUNT 40
#define WC_IR_COUNT 13
#define WC_PLAN_MAX 12

enum { HR_CMD = 0, HR_ARG1 = 1, HR_ARG2 = 2, HR_SEQ = 3, HR_HB_KIOSK = 4, HR_CASH_ENABLE = 5, HR_PLAN_COUNT = 10, HR_PLAN = 11 };
enum {
  IR_STATE = 0, IR_STEP = 1, IR_REMAINING_S = 2, IR_POSITION = 3, IR_ERROR = 4, IR_ACK_SEQ = 5, IR_HB_PLC = 6,
  IR_ACTIVE_FN = 7, IR_FN_LEFT_S = 8, IR_WASH_COUNTER = 9, IR_CASH_PULSES = 10
};
enum { CMD_NONE = 0, CMD_START = 1, CMD_SOFT_STOP = 2, CMD_RESET = 3, CMD_SET_FUNCTION = 4 };

/* STATE báo cho kiosk (30001) */
enum { ST_READY = 0, ST_WAIT_CAR = 1, ST_WASHING = 2, ST_DONE = 3, ST_FAULT = 4, ST_MAINT = 5, ST_ESTOP = 6 };
/* POSITION (30004) */
enum { POS_NONE = 0, POS_FORWARD = 1, POS_STOP_OK = 2, POS_BACK = 3 };

/* Mã chức năng (40002 với lệnh 4, kế hoạch 40012.., 30008) */
enum { FN_NONE = 0, FN_WATER = 1, FN_FOAM = 2, FN_BRUSH = 3, FN_WAX = 4, FN_DRY = 5, FN_UNDERBODY = 6, FN_VACUUM = 7, FN_AIR = 8 };
#define WC_FN_BIT(fn) (1u << (fn))

/* Mã lỗi (30005) */
enum {
  ERR_NONE = 0,
  ERR_THERMAL = 101,        /* rơ le nhiệt một động cơ tác động */
  ERR_TRAVEL_TIMEOUT = 102, /* cổng chạy quá lâu không tới công tắc hành trình */
  ERR_LIMITS = 103,         /* hai công tắc hành trình cùng báo: hỏng cảm biến / đứt dây */
  ERR_CAR_MOVED = 104,      /* xe rời vị trí khi đang rửa */
  ERR_WATER = 105,          /* mất áp nước khi bơm chạy */
  ERR_NOT_HOME = 106,       /* cổng không ở vị trí gốc (bật nguồn, về gốc thất bại) */
  ERR_ESTOP = 900           /* dừng khẩn */
};

/* Ngõ vào số. true = đúng nghĩa của tên (sketch tự đảo mức nếu cảm biến thường đóng). */
typedef struct {
  bool estop_ok;     /* mạch dừng khẩn bình thường (tiếp điểm phụ rơ le an toàn) */
  bool thermal_ok;   /* chuỗi tiếp điểm NC của các rơ le nhiệt bình thường */
  bool car_present;  /* còn xe trong khoang */
  bool car_stop_ok;  /* bánh trước ở đúng vị trí dừng */
  bool car_too_far;  /* xe chạy quá vạch dừng */
  bool gantry_home;  /* công tắc hành trình gốc (đầu ray) */
  bool gantry_end;   /* công tắc hành trình cuối ray */
  bool water_ok;     /* có áp nước / bồn đủ nước. Không lắp thì nối cầu lên 24V */
  bool reset_btn;    /* nút reset lỗi ở tủ */
  bool maint_sw;     /* công tắc bảo trì (tay) */
  bool cash_pulse;   /* xung máy nhận tiền giấy */
} wc_inputs;

/* Ngõ ra. Sketch/PLC ánh xạ sang contactor, relay trung gian và đèn. */
typedef struct {
  bool gantry_fwd;   /* K1: cổng chạy tới */
  bool gantry_rev;   /* K2: cổng chạy lùi */
  bool brushes;      /* K3: 2 động cơ chổi đứng */
  bool pump;         /* K4: bơm nước áp lực */
  bool foam;         /* R1: van / bơm định lượng xà phòng */
  bool wax;          /* R2: van phủ bóng */
  bool underbody;    /* R3: van rửa gầm */
  bool dryer;        /* R4: quạt sấy (động cơ lớn thì qua contactor riêng) */
  bool lamp_green;   /* đèn xanh: mời tiến / mời ra */
  bool lamp_yellow;  /* đèn vàng: lùi lại / đang rửa */
  bool lamp_red;     /* đèn đỏ: dừng */
  bool cash_enable;  /* chân cho phép nhận tiền của máy nhận tiền giấy */
} wc_outputs;

typedef struct {
  uint16_t fn_mask;          /* chức năng máy có (WC_FN_BIT). Kế hoạch có chức năng ngoài mask thì từ chối lệnh 1 */
  bool self_bay_enabled;     /* cho phép lệnh 4 (khoang tự rửa) dùng bơm/van của máy này */
  uint32_t wait_car_ms;      /* chờ xe vào vị trí tối đa, quá thì về SẴN SÀNG */
  uint32_t car_settle_ms;    /* xe phải đứng yên đúng vị trí ngần này mới bắt đầu rửa */
  uint32_t car_lost_ms;      /* xe rời vị trí lâu hơn ngần này khi đang rửa thì báo lỗi */
  uint32_t exit_clear_ms;    /* không còn xe liền ngần này thì coi là xe đã ra */
  uint32_t travel_max_ms;    /* một hành trình cổng tối đa */
  uint32_t reverse_dead_ms;  /* nghỉ giữa hai lần đảo chiều cổng */
  uint32_t water_low_ms;     /* mất áp nước lâu hơn ngần này khi bơm chạy thì báo lỗi */
  uint32_t kiosk_silent_ms;  /* kiosk im lặng lâu hơn ngần này thì tắt chức năng tự rửa */
  uint32_t debounce_ms;      /* lọc nhiễu xung tiền */
} wc_config;

typedef struct { uint16_t fn; uint16_t seconds; } wc_stage;

typedef enum { M_IDLE = 0, M_FWD, M_REV, M_DEAD } wc_motion;
typedef enum { RCV_HOMING = 0, RCV_CLEAR } wc_recover;

typedef struct {
  wc_config cfg;
  uint16_t hr[WC_HR_COUNT];
  uint16_t ir[WC_IR_COUNT];
  wc_inputs in;
  wc_outputs out;

  int state;            /* ST_*, cộng thêm trạng thái nội bộ ST_RECOVER (báo ra là 5) */
  uint32_t state_ms;    /* thời gian ở trạng thái hiện tại */
  uint16_t last_seq;
  uint16_t error;

  /* kế hoạch đang chạy */
  wc_stage plan[WC_PLAN_MAX];
  int plan_len;
  int stage;            /* 0-based */
  uint32_t stage_ms;
  bool returning;       /* hết công đoạn (hoặc dừng mềm): tắt chức năng, cổng về gốc */
  bool underbody_opt;

  /* cổng */
  wc_motion motion;
  wc_motion next_dir;   /* hướng sẽ chạy sau thời gian nghỉ */
  uint32_t motion_ms;

  /* bộ đếm phụ */
  uint32_t settle_ms, car_lost_acc, exit_ms, water_low_acc;
  wc_recover recover;

  /* khoang tự rửa */
  uint16_t self_fn;
  uint32_t self_left_ms;

  /* nhịp tim, tiền */
  uint32_t hb_ms;
  uint16_t last_kiosk_hb;
  uint32_t kiosk_silent_acc;
  bool cash_level, cash_counted;
  uint32_t cash_stable_ms;

  uint32_t blink_ms;
} wc_machine;

#define ST_RECOVER 7 /* nội bộ: về gốc sau reset / chờ xe ra; báo ra kiosk là ST_MAINT */

void wc_default_config(wc_config *cfg);
/* wash_counter và cash_pulses lấy từ bộ nhớ giữ khi mất điện (0 nếu không có). */
void wc_init(wc_machine *m, const wc_config *cfg, const wc_inputs *in, uint16_t wash_counter, uint16_t cash_pulses);
/* Gọi sau khi Modbus ghi vào hr[] để xử lý lệnh ngay (ACK có liền ở 30006). */
void wc_on_write(wc_machine *m);
/* Gọi đều đặn (khuyên 10 ms). Cập nhật m->out và m->ir. */
void wc_tick(wc_machine *m, const wc_inputs *in, uint32_t dt_ms);
/* Trạng thái báo ra (30001) */
int wc_reported_state(const wc_machine *m);

#ifdef __cplusplus
}
#endif
#endif
