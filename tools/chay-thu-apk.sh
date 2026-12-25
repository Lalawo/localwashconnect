#!/usr/bin/env bash
# Chạy thử hai file APK trên máy Android đang nối với adb (APK-02). Cần apk/ và thu/ do build-apk.yml tạo ra.
# Máy rửa giả chạy trên máy tính này, máy Android giả lập gọi tới qua địa chỉ 10.0.2.2.
set -u
mkdir -p anh-chay-thu
adb wait-for-device
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 0
loi=0
for m in mohinh1 mohinh2; do
  echo "== $m"
  node tools/plc-simulator.js 1502 15 < /dev/null > "anh-chay-thu/$m-tu1.log" 2>&1 & p1=$!
  node tools/plc-simulator.js 1503 15 < /dev/null > "anh-chay-thu/$m-tu2.log" 2>&1 & p2=$!
  adb logcat -c || true
  # Cài -r được cả hai: mỗi mô hình là một ứng dụng riêng.
  adb install -r -g "apk/localwashconnect-$m.apk" && adb install -r -g "thu/$m-thu.apk" || loi=1
  timeout 420 adb shell am instrument -w "vn.localwashconnect.kiosk.$m.test/androidx.test.runner.AndroidJUnitRunner" | tee "anh-chay-thu/$m-ketqua.txt"
  # am instrument luôn trả mã 0 nên phải đọc kết quả.
  grep -q "^OK (" "anh-chay-thu/$m-ketqua.txt" || loi=1
  adb logcat -d -s LocalWashConnect:V AndroidRuntime:E chromium:E > "anh-chay-thu/$m-nhat-ky.txt" || true
  for f in $(adb shell ls /data/local/tmp | tr -d '\r' | grep "^$m-.*png$"); do adb pull "/data/local/tmp/$f" anh-chay-thu/ || true; done
  adb shell am force-stop "vn.localwashconnect.kiosk.$m"
  kill $p1 $p2 2>/dev/null
done
exit $loi
