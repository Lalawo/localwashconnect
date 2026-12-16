(*
  Chương trình máy rửa tự động (cổng chạy dọc xe, 2 chổi đứng) bằng Structured Text IEC 61131-3.
  Cùng máy trạng thái, cùng mã lỗi với lõi C firmware/may-rua/MayRua/wash_core.c (lõi C đã được kiểm thử
  tự động qua Modbus TCP: tools/test/plc-firmware.test.js). Bản ST này CHƯA biên dịch thử trên phần mềm PLC thật:
  khi nạp vào PLC, kỹ thuật viên phải chạy lại các kịch bản ở mục "Nghiệm thu" của firmware/may-rua/README.md.

  Dùng cho PLC có Structured Text: CODESYS, GX Works2/GX Works3 (FX3U/FX5U), Delta ISPSoft (AS/DVP), ...
  HR là 40001..40040 (HR[0] = 40001), IR là 30001..30013 (IR[0] = 30001). Ánh xạ hai mảng này vào vùng
  Modbus slave của PLC (xem README, mục "Ánh xạ thanh ghi"). Trình biên dịch kiểu nghiêm ngặt không cho cộng trực tiếp
  trên WORD (ví dụ IR[6] := IR[6] + 1): khi đó đổi sang UINT, cộng, rồi đổi lại.

  AN TOÀN: dừng khẩn cắt cứng cuộn hút contactor qua rơ le an toàn; công tắc hành trình cuối cắt cứng contactor
  tới/lùi; contactor tới/lùi khóa chéo bằng tiếp điểm NC. Chương trình này chỉ là lớp giám sát thứ hai.
*)

FUNCTION_BLOCK FB_MayRua
VAR_INPUT
  xEstopOk      : BOOL;  (* X0 dừng khẩn bình thường *)
  xThermalOk    : BOOL;  (* X1 chuỗi rơ le nhiệt bình thường *)
  xCarPresent   : BOOL;  (* X2 còn xe trong khoang *)
  xCarStopOk    : BOOL;  (* X3 xe đúng vị trí dừng *)
  xCarTooFar    : BOOL;  (* X4 xe quá vạch *)
  xGantryHome   : BOOL;  (* X5 công tắc hành trình gốc *)
  xGantryEnd    : BOOL;  (* X6 công tắc hành trình cuối ray *)
  xWaterOk      : BOOL;  (* X7 có áp nước *)
  xResetBtn     : BOOL;  (* X10 nút reset *)
  xMaintSw      : BOOL;  (* X11 công tắc bảo trì *)
  xCashPulse    : BOOL;  (* X12 xung máy nhận tiền *)
  wFnMask       : WORD := 16#005F; (* chức năng máy có: bit 0 NONE,1 WATER,2 FOAM,3 BRUSH,4 WAX,6 UNDERBODY. Có sấy: thêm 16#0020 *)
  xSelfBayEnabled : BOOL := FALSE; (* cho phép lệnh 4 (khoang tự rửa) *)
END_VAR
VAR_OUTPUT
  qGantryFwd    : BOOL;  (* Y0 K1 cổng chạy tới *)
  qGantryRev    : BOOL;  (* Y1 K2 cổng chạy lùi *)
  qBrushes      : BOOL;  (* Y2 K3 2 động cơ chổi *)
  qPump         : BOOL;  (* Y3 K4 bơm nước *)
  qFoam         : BOOL;  (* Y4 R1 xà phòng *)
  qWax          : BOOL;  (* Y5 R2 phủ bóng *)
  qUnderbody    : BOOL;  (* Y6 R3 rửa gầm *)
  qDryer        : BOOL;  (* Y7 R4 quạt sấy *)
  qLampGreen    : BOOL;  (* Y10 *)
  qLampYellow   : BOOL;  (* Y11 *)
  qLampRed      : BOOL;  (* Y12 *)
  qCashEnable   : BOOL;  (* Y13 cho phép máy nhận tiền *)
END_VAR
VAR_IN_OUT
  HR : ARRAY[0..39] OF WORD;  (* kiosk ghi *)
  IR : ARRAY[0..12] OF WORD;  (* kiosk đọc. IR[9] bộ đếm lượt, IR[10] xung tiền: đặt mảng này ở vùng nhớ giữ khi mất điện *)
END_VAR
VAR CONSTANT
  ST_READY : INT := 0; ST_WAIT_CAR : INT := 1; ST_WASHING : INT := 2; ST_DONE : INT := 3;
  ST_FAULT : INT := 4; ST_MAINT : INT := 5; ST_ESTOP : INT := 6; ST_RECOVER : INT := 7; (* 7 báo ra là 5 *)
  M_IDLE : INT := 0; M_FWD : INT := 1; M_REV : INT := 2; M_DEAD : INT := 3;
  ERR_THERMAL : WORD := 101; ERR_TRAVEL : WORD := 102; ERR_LIMITS : WORD := 103; ERR_CAR_MOVED : WORD := 104;
  ERR_WATER : WORD := 105; ERR_NOT_HOME : WORD := 106; ERR_ESTOP : WORD := 900;
  PLAN_MAX : INT := 12;
END_VAR
VAR
  iState     : INT := -1;   (* -1: chưa khởi động *)
  wError     : WORD;
  wLastSeq   : WORD;
  aFn        : ARRAY[0..11] OF WORD;
  aSec       : ARRAY[0..11] OF WORD;
  iPlanLen   : INT;
  iStage     : INT;         (* 0-based *)
  xReturning : BOOL;
  xUnderOpt  : BOOL;
  iMotion    : INT;
  iNextDir   : INT;
  xRecoverClear : BOOL;     (* FALSE: đang về gốc, TRUE: chờ xe ra *)
  wSelfFn    : WORD;
  wSelfSec   : WORD;
  wLastKioskHb : WORD;
  xCashLevel : BOOL;

  i, n       : INT;
  wCmd, wSeq, wFn, wSec, wOpt, wId : WORD;
  xOk, xGoHome, xBlink, xMotionChange, xSelfRestart : BOOL;
  wTimeoutErr : WORD;
  udRem      : UDINT;

  tWaitCar   : TON;  tSettle : TON;  tCarLost : TON;  tExit : TON;
  tTravel    : TON;  tDead   : TON;  tWater   : TON;  tStage : TON;
  tSelf      : TON;  tKioskSilent : TON;  tHb : TON;  tBlink : TON;
  tCashOn    : TON;  tCashOff : TON;
  rtReset    : R_TRIG;  rtCash : R_TRIG;
END_VAR

(* ================= Khởi động ================= *)
IF iState = -1 THEN
  xCashLevel := xCashPulse;
  IF NOT xEstopOk THEN iState := ST_ESTOP; wError := ERR_ESTOP;
  ELSIF NOT xThermalOk THEN iState := ST_FAULT; wError := ERR_THERMAL;
  ELSIF NOT xGantryHome THEN iState := ST_FAULT; wError := ERR_NOT_HOME;  (* không tự chạy cổng khi vừa bật nguồn *)
  ELSIF xCarPresent THEN iState := ST_RECOVER; xRecoverClear := TRUE;
  ELSE iState := ST_READY;
  END_IF;
END_IF;

(* ================= Nhịp tim, xung tiền ================= *)
tHb(IN := NOT tHb.Q, PT := T#1S);
IF tHb.Q THEN IR[6] := IR[6] + 1; END_IF;
tBlink(IN := NOT tBlink.Q, PT := T#1S);
xBlink := tBlink.ET < T#500MS;

tKioskSilent(IN := HR[4] = wLastKioskHb, PT := T#10S);
wLastKioskHb := HR[4];

tCashOn(IN := xCashPulse, PT := T#20MS);
tCashOff(IN := NOT xCashPulse, PT := T#20MS);
IF tCashOn.Q THEN xCashLevel := TRUE; ELSIF tCashOff.Q THEN xCashLevel := FALSE; END_IF;
rtCash(CLK := xCashLevel);
IF rtCash.Q THEN IR[10] := IR[10] + 1; END_IF;  (* đếm ở mọi trạng thái, đếm vòng 0..65535 *)

(* ================= Khoang tự rửa: tự tắt ================= *)
tSelf(IN := wSelfFn <> 0 AND NOT xSelfRestart, PT := UDINT_TO_TIME(WORD_TO_UDINT(wSelfSec) * 1000));
xSelfRestart := FALSE;
IF wSelfFn <> 0 AND (tSelf.Q OR tKioskSilent.Q) THEN wSelfFn := 0; END_IF;

(* ================= Lệnh từ kiosk: mỗi số thứ tự lệnh xét một lần ================= *)
wCmd := HR[0]; wSeq := HR[3];
IF wCmd <> 0 AND wSeq <> wLastSeq THEN
  wLastSeq := wSeq;
  xOk := FALSE;
  CASE WORD_TO_INT(wCmd) OF
  1: (* BẮT ĐẦU *)
    IF iState = ST_READY AND wSelfFn = 0 AND HR[10] <= 12 THEN
      xOk := TRUE;
      n := WORD_TO_INT(HR[10]);
      IF n > 0 THEN
        FOR i := 0 TO n - 1 DO
          wFn := HR[11 + 2 * i]; wSec := HR[12 + 2 * i];
          IF wFn > 8 THEN xOk := FALSE;
          ELSIF (SHR(wFnMask, WORD_TO_INT(wFn)) AND 16#0001) = 0 THEN xOk := FALSE; END_IF;
          IF wSec < 1 THEN wSec := 1; ELSIF wSec > 1800 THEN wSec := 1800; END_IF;
          aFn[i] := wFn; aSec[i] := wSec;
        END_FOR;
      ELSE
        (* Chương trình có sẵn khi kiosk không gửi kế hoạch *)
        wId := HR[1];
        IF wId = 1 THEN
          n := 4; aFn[0] := 1; aSec[0] := 40; aFn[1] := 2; aSec[1] := 30; aFn[2] := 3; aSec[2] := 60; aFn[3] := 1; aSec[3] := 40;
        ELSIF wId = 2 THEN
          n := 5; aFn[0] := 1; aSec[0] := 40; aFn[1] := 2; aSec[1] := 30; aFn[2] := 3; aSec[2] := 70; aFn[3] := 1; aSec[3] := 30;
          aFn[4] := 4; aSec[4] := 30;
        ELSIF wId = 3 THEN
          n := 6; aFn[0] := 6; aSec[0] := 40; aFn[1] := 1; aSec[1] := 30; aFn[2] := 2; aSec[2] := 30; aFn[3] := 3; aSec[3] := 80;
          aFn[4] := 1; aSec[4] := 30; aFn[5] := 4; aSec[5] := 30;
        ELSE
          xOk := FALSE;
        END_IF;
        IF xOk THEN
          FOR i := 0 TO n - 1 DO
            IF (SHR(wFnMask, WORD_TO_INT(aFn[i])) AND 16#0001) = 0 THEN xOk := FALSE; END_IF;
          END_FOR;
        END_IF;
      END_IF;
      IF xOk THEN
        iPlanLen := n;
        wOpt := HR[2];
        xUnderOpt := (wOpt AND 16#0001) <> 0 AND (wFnMask AND 16#0040) <> 0;
        IF xUnderOpt THEN aSec[0] := aSec[0] + 40; END_IF;                                     (* rửa gầm thêm *)
        IF (wOpt AND 16#0002) <> 0 AND (wFnMask AND 16#0020) <> 0 THEN aSec[n - 1] := aSec[n - 1] + 30; END_IF; (* sấy kỹ *)
        iStage := 0; xReturning := FALSE; wError := 0;
        iState := ST_WAIT_CAR;
      END_IF;
    END_IF;
  2: (* DỪNG MỀM *)
    xOk := TRUE;
    IF iState = ST_WAIT_CAR THEN iState := ST_READY;
    ELSIF iState = ST_WASHING THEN xReturning := TRUE; END_IF;
  3: (* RESET LỖI *)
    IF iState <> ST_FAULT AND iState <> ST_ESTOP THEN xOk := TRUE;
    ELSIF xEstopOk AND xThermalOk THEN
      xOk := TRUE; wError := 0; iMotion := M_IDLE; xRecoverClear := xGantryHome; iState := ST_RECOVER;
    END_IF;
  4: (* BẬT/TẮT CHỨC NĂNG TỰ RỬA *)
    wFn := HR[1];
    IF wFn = 0 THEN xOk := TRUE; wSelfFn := 0;
    ELSIF xSelfBayEnabled AND iState = ST_READY AND wFn <= 8 AND (SHR(wFnMask, WORD_TO_INT(wFn)) AND 16#0001) <> 0 THEN
      xOk := TRUE;
      wSelfFn := wFn;
      wSelfSec := HR[2]; IF wSelfSec < 1 THEN wSelfSec := 1; END_IF;
      xSelfRestart := TRUE;  (* đếm lại số giây tối đa từ đầu *)
    END_IF;
  END_CASE;
  IF xOk THEN IR[5] := wSeq; END_IF;  (* từ chối thì không chép SEQ *)
END_IF;

(* ================= Ưu tiên an toàn ================= *)
rtReset(CLK := xResetBtn);
IF NOT xEstopOk THEN
  IF iState <> ST_ESTOP THEN iState := ST_ESTOP; wError := ERR_ESTOP; wSelfFn := 0; iMotion := M_IDLE; xReturning := FALSE; END_IF;
ELSIF iState <> ST_FAULT AND iState <> ST_ESTOP THEN
  IF NOT xThermalOk THEN iState := ST_FAULT; wError := ERR_THERMAL;
  ELSIF xGantryHome AND xGantryEnd THEN iState := ST_FAULT; wError := ERR_LIMITS;
  ELSIF xMaintSw AND iState <> ST_MAINT THEN iState := ST_MAINT;
  END_IF;
  IF iState = ST_FAULT OR iState = ST_MAINT THEN wSelfFn := 0; iMotion := M_IDLE; xReturning := FALSE; END_IF;
END_IF;
IF rtReset.Q AND (iState = ST_FAULT OR iState = ST_ESTOP) AND xEstopOk AND xThermalOk THEN
  wError := 0; iMotion := M_IDLE; xRecoverClear := xGantryHome; iState := ST_RECOVER;
END_IF;

(* ================= Máy trạng thái ================= *)
tWaitCar(IN := iState = ST_WAIT_CAR, PT := T#120S);
tSettle(IN := iState = ST_WAIT_CAR AND xCarStopOk AND NOT xCarTooFar, PT := T#2S);
tCarLost(IN := iState = ST_WASHING AND (NOT xCarStopOk OR xCarTooFar), PT := T#1500MS);
tWater(IN := iState = ST_WASHING AND qPump AND NOT xWaterOk, PT := T#3S);
tExit(IN := (iState = ST_DONE OR (iState = ST_RECOVER AND xRecoverClear)) AND NOT xCarPresent, PT := T#2S);

xGoHome := FALSE;
wTimeoutErr := ERR_TRAVEL;
CASE iState OF
ST_WAIT_CAR:
  IF tWaitCar.Q THEN iState := ST_READY;                    (* quá lâu không có xe: về sẵn sàng, không rửa *)
  ELSIF tSettle.Q THEN iState := ST_WASHING; iStage := 0; xReturning := FALSE; iMotion := M_IDLE;
  END_IF;
ST_WASHING:
  IF tCarLost.Q THEN iState := ST_FAULT; wError := ERR_CAR_MOVED; iMotion := M_IDLE;
  ELSIF tWater.Q THEN iState := ST_FAULT; wError := ERR_WATER; iMotion := M_IDLE;
  ELSE
    IF NOT xReturning AND tStage.Q THEN
      iStage := iStage + 1;
      IF iStage >= iPlanLen THEN iStage := iPlanLen - 1; xReturning := TRUE; END_IF;
    END_IF;
    xGoHome := xReturning;
  END_IF;
ST_DONE:
  IF tExit.Q THEN iState := ST_READY; END_IF;                (* chỉ về 0 khi xe đã rời khoang *)
ST_RECOVER:
  IF NOT xRecoverClear THEN xGoHome := TRUE; wTimeoutErr := ERR_NOT_HOME;
  ELSIF tExit.Q THEN iState := ST_READY;
  END_IF;
ST_MAINT:
  IF NOT xMaintSw THEN iMotion := M_IDLE; xRecoverClear := xGantryHome; iState := ST_RECOVER; END_IF;
END_CASE;

(* Bộ đếm thời gian công đoạn: IN tắt một vòng quét khi vừa sang công đoạn mới để đếm lại *)
tStage(IN := iState = ST_WASHING AND NOT xReturning AND NOT tStage.Q,
       PT := UDINT_TO_TIME(WORD_TO_UDINT(aSec[iStage]) * 1000));

(* ================= Cổng chạy dọc xe ================= *)
xMotionChange := FALSE;
IF iState = ST_WASHING OR (iState = ST_RECOVER AND NOT xRecoverClear) THEN
  CASE iMotion OF
  M_IDLE:
    IF xGoHome THEN
      IF NOT xGantryHome THEN iMotion := M_REV; xMotionChange := TRUE; END_IF;
    ELSIF xGantryHome THEN iMotion := M_FWD; xMotionChange := TRUE;
    ELSE iMotion := M_REV; xMotionChange := TRUE;
    END_IF;
  M_FWD:
    IF xGoHome OR xGantryEnd THEN iMotion := M_DEAD; iNextDir := M_REV; xMotionChange := TRUE;
    ELSIF tTravel.Q THEN iState := ST_FAULT; wError := wTimeoutErr; iMotion := M_IDLE;
    END_IF;
  M_REV:
    IF xGantryHome THEN
      IF xGoHome THEN iMotion := M_IDLE; ELSE iMotion := M_DEAD; iNextDir := M_FWD; END_IF;
      xMotionChange := TRUE;
    ELSIF tTravel.Q THEN iState := ST_FAULT; wError := wTimeoutErr; iMotion := M_IDLE;
    END_IF;
  M_DEAD:
    IF tDead.Q THEN
      IF xGoHome AND iNextDir = M_FWD THEN iMotion := M_IDLE; ELSE iMotion := iNextDir; END_IF;
      xMotionChange := TRUE;
    END_IF;
  END_CASE;
  (* Hết công đoạn và cổng đã đứng ở gốc: hoàn tất *)
  IF iState = ST_WASHING AND xReturning AND iMotion = M_IDLE AND xGantryHome THEN
    IR[9] := IR[9] + 1; iState := ST_DONE;
  ELSIF iState = ST_RECOVER AND iMotion = M_IDLE AND xGantryHome THEN
    xRecoverClear := TRUE;
  END_IF;
ELSE
  iMotion := M_IDLE;
END_IF;
tTravel(IN := (iMotion = M_FWD OR iMotion = M_REV) AND NOT xMotionChange, PT := T#40S);
tDead(IN := iMotion = M_DEAD AND NOT xMotionChange, PT := T#500MS);

(* ================= Ngõ ra ================= *)
qGantryFwd := FALSE; qGantryRev := FALSE; qBrushes := FALSE; qPump := FALSE; qFoam := FALSE; qWax := FALSE;
qUnderbody := FALSE; qDryer := FALSE; qLampGreen := FALSE; qLampYellow := FALSE; qLampRed := FALSE;
wFn := 16#FFFF;  (* không có chức năng *)
CASE iState OF
ST_READY:
  qLampRed := TRUE;
  IF wSelfFn <> 0 THEN wFn := wSelfFn; END_IF;
ST_WAIT_CAR:
  IF xCarTooFar THEN qLampYellow := TRUE;      (* lùi lại *)
  ELSIF xCarStopOk THEN qLampRed := TRUE;      (* dừng *)
  ELSE qLampGreen := TRUE;                     (* tiến vào *)
  END_IF;
ST_WASHING:
  qLampRed := TRUE; qLampYellow := TRUE;
  qGantryFwd := iMotion = M_FWD; qGantryRev := iMotion = M_REV;
  IF NOT xReturning THEN
    wFn := aFn[iStage];
    IF xUnderOpt AND iStage = 0 THEN qPump := TRUE; qUnderbody := TRUE; END_IF;
  END_IF;
ST_DONE:
  qLampGreen := TRUE;                          (* mời ra *)
ST_RECOVER:
  qGantryFwd := iMotion = M_FWD; qGantryRev := iMotion = M_REV;
  IF xRecoverClear THEN qLampGreen := xBlink; ELSE qLampYellow := xBlink; END_IF;
ST_MAINT:
  qLampYellow := TRUE;
ST_FAULT:
  qLampRed := xBlink; qLampYellow := xBlink;
ST_ESTOP:
  qLampRed := TRUE;
END_CASE;
CASE WORD_TO_INT(wFn) OF
0: qPump := TRUE; qBrushes := TRUE;          (* công đoạn "máy tự xử lý" *)
1: qPump := TRUE;
2: qPump := TRUE; qFoam := TRUE;
3: qPump := TRUE; qBrushes := TRUE;
4: qPump := TRUE; qWax := TRUE;
5: qDryer := TRUE;
6: qPump := TRUE; qUnderbody := TRUE;
END_CASE;
qCashEnable := HR[5] = 1 AND iState <> ST_ESTOP;

(* Khóa liên động cuối cùng *)
IF qGantryFwd AND qGantryRev THEN qGantryFwd := FALSE; qGantryRev := FALSE; END_IF;
IF xGantryEnd THEN qGantryFwd := FALSE; END_IF;
IF xGantryHome THEN qGantryRev := FALSE; END_IF;
IF NOT xEstopOk OR NOT xThermalOk THEN
  qGantryFwd := FALSE; qGantryRev := FALSE; qBrushes := FALSE; qPump := FALSE;
  qFoam := FALSE; qWax := FALSE; qUnderbody := FALSE; qDryer := FALSE;
END_IF;

(* ================= Thanh ghi kiosk đọc ================= *)
IF iState = ST_RECOVER THEN IR[0] := INT_TO_WORD(ST_MAINT); ELSE IR[0] := INT_TO_WORD(iState); END_IF;
IF iState = ST_WASHING THEN IR[1] := INT_TO_WORD(iStage + 1); ELSE IR[1] := 0; END_IF;
udRem := 0;
IF iState = ST_WAIT_CAR THEN
  FOR i := 0 TO iPlanLen - 1 DO udRem := udRem + WORD_TO_UDINT(aSec[i]); END_FOR;
ELSIF iState = ST_WASHING AND NOT xReturning THEN
  FOR i := iStage TO iPlanLen - 1 DO udRem := udRem + WORD_TO_UDINT(aSec[i]) * 1000; END_FOR;
  udRem := (udRem - TIME_TO_UDINT(tStage.ET) + 999) / 1000;
END_IF;
IR[2] := UDINT_TO_WORD(udRem);
IF xCarTooFar THEN IR[3] := 3; ELSIF xCarStopOk THEN IR[3] := 2; ELSIF xCarPresent THEN IR[3] := 1; ELSE IR[3] := 0; END_IF;
IR[4] := wError;
IR[7] := wSelfFn;
IF wSelfFn <> 0 THEN
  IR[8] := UDINT_TO_WORD((WORD_TO_UDINT(wSelfSec) * 1000 - TIME_TO_UDINT(tSelf.ET) + 999) / 1000);
ELSE
  IR[8] := 0;
END_IF;
IR[11] := 0; IR[12] := 0;
END_FUNCTION_BLOCK


(* Ví dụ chương trình chính: nối FB với ngõ vào/ra thật và vùng Modbus. Đổi địa chỉ theo PLC của bạn. *)
PROGRAM PLC_PRG
VAR
  fbMay : FB_MayRua;
END_VAR
VAR_EXTERNAL
  gHR : ARRAY[0..39] OF WORD;  (* vùng holding register Modbus slave: 40001.. *)
  gIR : ARRAY[0..12] OF WORD;  (* vùng input register Modbus slave: 30001.., giữ khi mất điện *)
  X0, X1, X2, X3, X4, X5, X6, X7, X10, X11, X12 : BOOL;
  Y0, Y1, Y2, Y3, Y4, Y5, Y6, Y7, Y10, Y11, Y12, Y13 : BOOL;
END_VAR
fbMay(xEstopOk := X0, xThermalOk := X1, xCarPresent := X2, xCarStopOk := X3, xCarTooFar := X4,
      xGantryHome := X5, xGantryEnd := X6, xWaterOk := X7, xResetBtn := X10, xMaintSw := X11, xCashPulse := X12,
      HR := gHR, IR := gIR);
Y0 := fbMay.qGantryFwd;  Y1 := fbMay.qGantryRev;  Y2 := fbMay.qBrushes;    Y3 := fbMay.qPump;
Y4 := fbMay.qFoam;       Y5 := fbMay.qWax;        Y6 := fbMay.qUnderbody;  Y7 := fbMay.qDryer;
Y10 := fbMay.qLampGreen; Y11 := fbMay.qLampYellow; Y12 := fbMay.qLampRed;  Y13 := fbMay.qCashEnable;
END_PROGRAM
