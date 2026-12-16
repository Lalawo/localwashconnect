/* Lõi chương trình máy rửa tự động. Xem wash_core.h và firmware/may-rua/README.md. */
#include "wash_core.h"
#include <string.h>

/* Chương trình có sẵn, chỉ dùng khi kiosk không gửi kế hoạch (40011 = 0). */
static const wc_stage PROG1[] = {{FN_WATER, 40}, {FN_FOAM, 30}, {FN_BRUSH, 60}, {FN_WATER, 40}};
static const wc_stage PROG2[] = {{FN_WATER, 40}, {FN_FOAM, 30}, {FN_BRUSH, 70}, {FN_WATER, 30}, {FN_WAX, 30}};
static const wc_stage PROG3[] = {{FN_UNDERBODY, 40}, {FN_WATER, 30}, {FN_FOAM, 30}, {FN_BRUSH, 80}, {FN_WATER, 30}, {FN_WAX, 30}};
static const struct { const wc_stage *s; int n; } PROGRAMS[] = {
  {0, 0}, {PROG1, 4}, {PROG2, 5}, {PROG3, 6},
};
#define PROGRAM_COUNT ((int)(sizeof(PROGRAMS) / sizeof(PROGRAMS[0])))

#define STAGE_MAX_S 1800u   /* một công đoạn tối đa 30 phút */
#define OPT_UNDERBODY_S 40u /* bit 0 của 40003: rửa gầm thêm ở công đoạn đầu */
#define OPT_EXTRA_DRY_S 30u /* bit 1 của 40003: sấy kỹ thêm ở công đoạn cuối */

void wc_default_config(wc_config *c) {
  memset(c, 0, sizeof(*c));
  /* Mặc định: bơm, xà phòng, chổi, phủ bóng, rửa gầm. Chưa có quạt sấy, hút bụi, khí nén. */
  c->fn_mask = WC_FN_BIT(FN_NONE) | WC_FN_BIT(FN_WATER) | WC_FN_BIT(FN_FOAM) | WC_FN_BIT(FN_BRUSH) |
               WC_FN_BIT(FN_WAX) | WC_FN_BIT(FN_UNDERBODY);
  c->self_bay_enabled = false;
  c->wait_car_ms = 120000;
  c->car_settle_ms = 2000;
  c->car_lost_ms = 1500;
  c->exit_clear_ms = 2000;
  c->travel_max_ms = 40000;
  c->reverse_dead_ms = 500;
  c->water_low_ms = 3000;
  c->kiosk_silent_ms = 10000;
  c->debounce_ms = 20;
}

static bool fn_supported(const wc_machine *m, uint16_t fn) { return fn <= FN_AIR && (m->cfg.fn_mask & WC_FN_BIT(fn)); }

static void self_off(wc_machine *m) { m->self_fn = 0; m->self_left_ms = 0; }

static void enter(wc_machine *m, int st) {
  m->state = st;
  m->state_ms = 0;
  m->settle_ms = m->car_lost_acc = m->exit_ms = m->water_low_acc = 0;
}

static void stop_motion(wc_machine *m) { m->motion = M_IDLE; m->motion_ms = 0; }

static void fault(wc_machine *m, uint16_t code) {
  self_off(m);
  stop_motion(m);
  m->returning = false;
  m->error = code;
  enter(m, code == ERR_ESTOP ? ST_ESTOP : ST_FAULT);
}

static void start_recover(wc_machine *m) {
  m->error = ERR_NONE;
  stop_motion(m);
  m->recover = m->in.gantry_home ? RCV_CLEAR : RCV_HOMING;
  enter(m, ST_RECOVER);
}

static void compute_outputs(wc_machine *m);
static void update_ir(wc_machine *m);

/* ===== Lệnh từ kiosk ===== */

static bool cmd_start(wc_machine *m) {
  if (m->state != ST_READY || m->self_fn != 0) return false;
  uint16_t n = m->hr[HR_PLAN_COUNT];
  if (n > WC_PLAN_MAX) return false;
  if (n > 0) {
    for (int i = 0; i < n; i++) {
      uint16_t fn = m->hr[HR_PLAN + 2 * i], sec = m->hr[HR_PLAN + 2 * i + 1];
      if (!fn_supported(m, fn)) return false; /* máy không có chức năng này: từ chối, kiosk ghi credit */
      m->plan[i].fn = fn;
      m->plan[i].seconds = sec < 1 ? 1 : (sec > STAGE_MAX_S ? STAGE_MAX_S : sec);
    }
  } else {
    uint16_t id = m->hr[HR_ARG1];
    if (id < 1 || id >= PROGRAM_COUNT) return false;
    n = (uint16_t)PROGRAMS[id].n;
    for (int i = 0; i < n; i++) {
      if (!fn_supported(m, PROGRAMS[id].s[i].fn)) return false;
      m->plan[i] = PROGRAMS[id].s[i];
    }
  }
  m->plan_len = n;
  uint16_t opt = m->hr[HR_ARG2];
  m->underbody_opt = (opt & 1) && fn_supported(m, FN_UNDERBODY);
  if (m->underbody_opt) m->plan[0].seconds += OPT_UNDERBODY_S;
  if ((opt & 2) && fn_supported(m, FN_DRY)) m->plan[n - 1].seconds += OPT_EXTRA_DRY_S;
  m->stage = 0;
  m->stage_ms = 0;
  m->returning = false;
  m->error = ERR_NONE;
  enter(m, ST_WAIT_CAR);
  return true;
}

static bool cmd_soft_stop(wc_machine *m) {
  if (m->state == ST_WAIT_CAR) enter(m, ST_READY);
  else if (m->state == ST_WASHING) m->returning = true; /* tắt chức năng, cổng về gốc, rồi HOÀN TẤT */
  return true;
}

static bool cmd_reset(wc_machine *m) {
  if (m->state != ST_FAULT && m->state != ST_ESTOP) return true; /* không có lỗi: coi như xong */
  if (!m->in.estop_ok || !m->in.thermal_ok) return false;         /* nguyên nhân còn đó: từ chối */
  start_recover(m);
  return true;
}

static bool cmd_set_function(wc_machine *m) {
  uint16_t fn = m->hr[HR_ARG1];
  if (fn == FN_NONE) { self_off(m); return true; }
  if (!m->cfg.self_bay_enabled || m->state != ST_READY || !fn_supported(m, fn)) return false;
  uint16_t sec = m->hr[HR_ARG2];
  m->self_fn = fn;
  m->self_left_ms = (uint32_t)(sec < 1 ? 1 : sec) * 1000u;
  return true;
}

void wc_on_write(wc_machine *m) {
  uint16_t cmd = m->hr[HR_CMD], seq = m->hr[HR_SEQ];
  /* Mỗi số thứ tự lệnh chỉ xét một lần. Từ chối thì không chép SEQ, kiosk gửi lại với số mới. */
  if (cmd == CMD_NONE || seq == m->last_seq) return;
  m->last_seq = seq;
  bool ok = false;
  switch (cmd) {
    case CMD_START: ok = cmd_start(m); break;
    case CMD_SOFT_STOP: ok = cmd_soft_stop(m); break;
    case CMD_RESET: ok = cmd_reset(m); break;
    case CMD_SET_FUNCTION: ok = cmd_set_function(m); break;
    default: ok = false;
  }
  if (ok) m->ir[IR_ACK_SEQ] = seq;
  compute_outputs(m);
  update_ir(m);
}

/* ===== Cổng chạy dọc xe ===== */

static void set_motion(wc_machine *m, wc_motion mo) { m->motion = mo; m->motion_ms = 0; }
static void reverse_after_dead(wc_machine *m, wc_motion next) { m->next_dir = next; set_motion(m, M_DEAD); }

/* go_home = true: chỉ chạy lùi về gốc rồi đứng. false: chạy qua lại giữa hai công tắc hành trình. */
static void gantry_run(wc_machine *m, bool go_home, uint16_t timeout_err) {
  const wc_inputs *in = &m->in;
  switch (m->motion) {
    case M_IDLE:
      if (go_home) { if (!in->gantry_home) set_motion(m, M_REV); }
      else set_motion(m, in->gantry_home ? M_FWD : M_REV);
      break;
    case M_FWD:
      if (go_home || in->gantry_end) reverse_after_dead(m, M_REV);
      else if (m->motion_ms > m->cfg.travel_max_ms) fault(m, timeout_err);
      break;
    case M_REV:
      if (in->gantry_home) { if (go_home) stop_motion(m); else reverse_after_dead(m, M_FWD); }
      else if (m->motion_ms > m->cfg.travel_max_ms) fault(m, timeout_err);
      break;
    case M_DEAD:
      if (m->motion_ms >= m->cfg.reverse_dead_ms) {
        if (go_home && m->next_dir == M_FWD) stop_motion(m);
        else set_motion(m, m->next_dir);
      }
      break;
  }
}

static bool gantry_parked(const wc_machine *m) { return m->motion == M_IDLE && m->in.gantry_home; }

/* ===== Trạng thái ===== */

static void step_wait_car(wc_machine *m, uint32_t dt) {
  if (m->state_ms > m->cfg.wait_car_ms) { enter(m, ST_READY); return; } /* quá lâu không có xe: về sẵn sàng, không rửa */
  if (m->in.car_stop_ok && !m->in.car_too_far) m->settle_ms += dt;
  else m->settle_ms = 0;
  if (m->settle_ms >= m->cfg.car_settle_ms) {
    m->stage = 0;
    m->stage_ms = 0;
    m->returning = false;
    stop_motion(m);
    enter(m, ST_WASHING);
  }
}

static void step_washing(wc_machine *m, uint32_t dt) {
  /* Xe phải đứng yên ở vị trí dừng suốt chu trình */
  if (!m->in.car_stop_ok || m->in.car_too_far) m->car_lost_acc += dt;
  else m->car_lost_acc = 0;
  if (m->car_lost_acc > m->cfg.car_lost_ms) { fault(m, ERR_CAR_MOVED); return; }
  /* Bơm chạy mà mất áp nước */
  if (m->out.pump && !m->in.water_ok) m->water_low_acc += dt;
  else m->water_low_acc = 0;
  if (m->water_low_acc > m->cfg.water_low_ms) { fault(m, ERR_WATER); return; }

  if (!m->returning) {
    m->stage_ms += dt;
    while (m->stage_ms >= (uint32_t)m->plan[m->stage].seconds * 1000u) {
      m->stage_ms -= (uint32_t)m->plan[m->stage].seconds * 1000u;
      if (++m->stage >= m->plan_len) { m->stage = m->plan_len - 1; m->returning = true; break; }
    }
  }
  gantry_run(m, m->returning, ERR_TRAVEL_TIMEOUT);
  if (m->state != ST_WASHING) return;
  if (m->returning && gantry_parked(m)) {
    m->ir[IR_WASH_COUNTER]++;
    enter(m, ST_DONE);
  }
}

static void step_done(wc_machine *m, uint32_t dt) {
  /* Chỉ về SẴN SÀNG khi xe đã rời khoang (kiosk bán lượt mới ngay khi thấy 0). */
  if (!m->in.car_present) m->exit_ms += dt;
  else m->exit_ms = 0;
  if (m->exit_ms >= m->cfg.exit_clear_ms) enter(m, ST_READY);
}

static void step_recover(wc_machine *m, uint32_t dt) {
  if (m->recover == RCV_HOMING) {
    gantry_run(m, true, ERR_NOT_HOME);
    if (m->state != ST_RECOVER) return;
    if (gantry_parked(m)) { m->recover = RCV_CLEAR; m->exit_ms = 0; }
    return;
  }
  if (!m->in.car_present) m->exit_ms += dt;
  else m->exit_ms = 0;
  if (m->exit_ms >= m->cfg.exit_clear_ms) enter(m, ST_READY);
}

/* ===== Ngõ ra ===== */

static void apply_fn(wc_outputs *o, uint16_t fn) {
  switch (fn) {
    case FN_NONE: o->pump = o->brushes = true; break; /* công đoạn "máy tự xử lý": nước + chổi */
    case FN_WATER: o->pump = true; break;
    case FN_FOAM: o->pump = o->foam = true; break;
    case FN_BRUSH: o->pump = o->brushes = true; break;
    case FN_WAX: o->pump = o->wax = true; break;
    case FN_DRY: o->dryer = true; break;
    case FN_UNDERBODY: o->pump = o->underbody = true; break;
    default: break; /* VACUUM, AIR: máy này không có */
  }
}

static void compute_outputs(wc_machine *m) {
  wc_outputs *o = &m->out;
  const wc_inputs *in = &m->in;
  bool blink = (m->blink_ms % 1000u) < 500u;
  memset(o, 0, sizeof(*o));
  bool moving = m->state == ST_WASHING || m->state == ST_RECOVER;
  if (moving) {
    o->gantry_fwd = m->motion == M_FWD;
    o->gantry_rev = m->motion == M_REV;
  }
  switch (m->state) {
    case ST_READY:
      o->lamp_red = true;
      if (m->self_fn) apply_fn(o, m->self_fn);
      break;
    case ST_WAIT_CAR:
      if (in->car_too_far) o->lamp_yellow = true;     /* lùi lại */
      else if (in->car_stop_ok) o->lamp_red = true;   /* dừng */
      else o->lamp_green = true;                      /* tiến vào */
      break;
    case ST_WASHING:
      o->lamp_red = true;
      o->lamp_yellow = true;
      if (!m->returning) {
        apply_fn(o, m->plan[m->stage].fn);
        if (m->underbody_opt && m->stage == 0) o->pump = o->underbody = true;
      }
      break;
    case ST_DONE: o->lamp_green = true; break;       /* mời ra */
    case ST_RECOVER:
      if (m->recover == RCV_HOMING) o->lamp_yellow = blink;
      else o->lamp_green = blink;
      break;
    case ST_MAINT: o->lamp_yellow = true; break;
    case ST_FAULT: o->lamp_red = blink; o->lamp_yellow = blink; break;
    case ST_ESTOP: o->lamp_red = true; break;
  }
  o->cash_enable = m->hr[HR_CASH_ENABLE] == 1 && m->state != ST_ESTOP;

  /* Khóa liên động cuối cùng (mạch cứng vẫn phải có, đây là lớp thứ hai) */
  if (o->gantry_fwd && o->gantry_rev) o->gantry_fwd = o->gantry_rev = false;
  if (in->gantry_end) o->gantry_fwd = false;
  if (in->gantry_home) o->gantry_rev = false;
  if (!in->estop_ok || !in->thermal_ok) {
    o->gantry_fwd = o->gantry_rev = o->brushes = o->pump = false;
    o->foam = o->wax = o->underbody = o->dryer = false;
  }
}

static uint16_t position_of(const wc_inputs *in) {
  if (in->car_too_far) return POS_BACK;
  if (in->car_stop_ok) return POS_STOP_OK;
  if (in->car_present) return POS_FORWARD;
  return POS_NONE;
}

static uint16_t remaining_s(const wc_machine *m) {
  if (m->state == ST_WAIT_CAR || (m->state == ST_WASHING && !m->returning)) {
    uint32_t ms = 0;
    for (int i = m->state == ST_WASHING ? m->stage : 0; i < m->plan_len; i++) ms += (uint32_t)m->plan[i].seconds * 1000u;
    if (m->state == ST_WASHING) ms -= m->stage_ms;
    return (uint16_t)((ms + 999u) / 1000u);
  }
  return 0;
}

int wc_reported_state(const wc_machine *m) { return m->state == ST_RECOVER ? ST_MAINT : m->state; }

static void update_ir(wc_machine *m) {
  uint16_t *ir = m->ir;
  ir[IR_STATE] = (uint16_t)wc_reported_state(m);
  ir[IR_STEP] = m->state == ST_WASHING ? (uint16_t)(m->stage + 1) : 0;
  ir[IR_REMAINING_S] = remaining_s(m);
  ir[IR_POSITION] = position_of(&m->in);
  ir[IR_ERROR] = m->error;
  ir[IR_ACTIVE_FN] = m->self_fn;
  ir[IR_FN_LEFT_S] = m->self_fn ? (uint16_t)((m->self_left_ms + 999u) / 1000u) : 0;
  ir[11] = ir[12] = 0;
}

/* ===== Khởi động và chu kỳ ===== */

void wc_init(wc_machine *m, const wc_config *cfg, const wc_inputs *in, uint16_t wash_counter, uint16_t cash_pulses) {
  memset(m, 0, sizeof(*m));
  m->cfg = *cfg;
  m->in = *in;
  m->ir[IR_WASH_COUNTER] = wash_counter;
  m->ir[IR_CASH_PULSES] = cash_pulses;
  m->cash_level = m->cash_counted = in->cash_pulse; /* xung đang mức 1 lúc bật nguồn thì không đếm */
  if (!in->estop_ok) fault(m, ERR_ESTOP);
  else if (!in->thermal_ok) fault(m, ERR_THERMAL);
  else if (!in->gantry_home) fault(m, ERR_NOT_HOME); /* không tự chạy cổng khi vừa bật nguồn: chờ bấm reset */
  else if (in->car_present) { m->recover = RCV_CLEAR; enter(m, ST_RECOVER); }
  else enter(m, ST_READY);
  compute_outputs(m);
  update_ir(m);
}

void wc_tick(wc_machine *m, const wc_inputs *in, uint32_t dt) {
  bool reset_edge = in->reset_btn && !m->in.reset_btn;
  m->in = *in;
  m->state_ms += dt;
  m->blink_ms += dt;
  m->motion_ms += dt;

  /* Nhịp tim PLC tăng mỗi giây */
  m->hb_ms += dt;
  while (m->hb_ms >= 1000u) { m->hb_ms -= 1000u; m->ir[IR_HB_PLC]++; }
  /* Nhịp tim kiosk */
  if (m->hr[HR_HB_KIOSK] != m->last_kiosk_hb) { m->last_kiosk_hb = m->hr[HR_HB_KIOSK]; m->kiosk_silent_acc = 0; }
  else if (m->kiosk_silent_acc < 0xFFFF0000u) m->kiosk_silent_acc += dt;

  /* Xung tiền: đếm cạnh lên sau khi lọc nhiễu. Đếm ở mọi trạng thái (tiền vào lúc khóa khe vẫn phải báo). */
  if (in->cash_pulse != m->cash_level) { m->cash_level = in->cash_pulse; m->cash_stable_ms = 0; }
  else m->cash_stable_ms += dt;
  if (m->cash_stable_ms >= m->cfg.debounce_ms) {
    if (m->cash_level && !m->cash_counted) { m->ir[IR_CASH_PULSES]++; m->cash_counted = true; }
    else if (!m->cash_level) m->cash_counted = false;
  }

  /* Khoang tự rửa: tự tắt khi hết giờ hoặc kiosk im lặng */
  if (m->self_fn) {
    if (m->self_left_ms <= dt || m->kiosk_silent_acc > m->cfg.kiosk_silent_ms) self_off(m);
    else m->self_left_ms -= dt;
  }

  /* Ưu tiên an toàn */
  if (!in->estop_ok) { if (m->state != ST_ESTOP) fault(m, ERR_ESTOP); }
  else if (m->state != ST_FAULT && m->state != ST_ESTOP) {
    if (!in->thermal_ok) fault(m, ERR_THERMAL);
    else if (in->gantry_home && in->gantry_end) fault(m, ERR_LIMITS);
    else if (in->maint_sw && m->state != ST_MAINT) { self_off(m); stop_motion(m); m->returning = false; enter(m, ST_MAINT); }
  }
  if (reset_edge && (m->state == ST_FAULT || m->state == ST_ESTOP)) cmd_reset(m);

  switch (m->state) {
    case ST_WAIT_CAR: step_wait_car(m, dt); break;
    case ST_WASHING: step_washing(m, dt); break;
    case ST_DONE: step_done(m, dt); break;
    case ST_RECOVER: step_recover(m, dt); break;
    case ST_MAINT: if (!in->maint_sw) start_recover(m); break;
    default: break; /* READY: chờ lệnh. FAULT/ESTOP: chờ reset */
  }
  compute_outputs(m);
  update_ir(m);
}
