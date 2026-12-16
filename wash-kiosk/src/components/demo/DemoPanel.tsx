"use client";
import { useState } from "react";
import type { DemoControls } from "@/services/adapters/types";
import { useKioskStore } from "@/store/kiosk.store";

/**
 * BẢNG ĐIỀU KHIỂN CHẾ ĐỘ DEMO: giả lập xe đến, ngân hàng báo tiền về, đút tiền mặt, máy lỗi.
 * Chỉ hiện khi NEXT_PUBLIC_KIOSK_MODE=demo. Không có trong bản live.
 */
export function DemoPanel({ demo }: { demo: DemoControls }) {
  const [open, setOpen] = useState(true);
  const status = useKioskStore((s) => s.status);
  const method = useKioskStore((s) => s.paymentMethod);

  const btns: [string, () => void][] = [];
  if (status === "IDLE" || status === "VEHICLE_DETECTED" || status === "ANPR_FAILED") {
    btns.push(["Xe 4W đến", () => demo.vehicleArrives("4W")], ["Xe 2W đến", () => demo.vehicleArrives("2W")], ["Đọc kém (68%)", () => demo.vehicleArrives("LOW_CONFIDENCE")], ["Không đọc được", () => demo.vehicleArrives("NO_PLATE")]);
  }
  if (status === "PAYMENT_PENDING") {
    if (method === "CASH") btns.push(["+10.000đ", () => demo.insertCash(10000)], ["+20.000đ", () => demo.insertCash(20000)], ["+50.000đ", () => demo.insertCash(50000)], ["+100.000đ", () => demo.insertCash(100000)], ["NV xác nhận đã thu", () => demo.staffConfirmsCash()]);
    else btns.push(["Ngân hàng báo tiền về", () => demo.gatewayConfirmsPayment()]);
  }
  if (status === "WASHING") btns.push(["Máy báo lỗi", () => demo.machineError()]);

  return (
    <div className="absolute left-[470px] top-[14px] z-50 flex max-w-[980px] items-center gap-3 rounded-xl border-2 border-orange-500 bg-orange-50/95 px-3 py-2 shadow-xl" data-demo-panel>
      <button className="flex flex-none flex-col items-start text-[12px] font-extrabold leading-tight tracking-wider text-orange-800" onClick={() => setOpen(!open)}>
        <span>DEMO</span><span>GIẢ LẬP {open ? "–" : "+"}</span>
      </button>
      {open && (
        <div className="flex flex-wrap gap-2">
          {btns.length ? (
            btns.map(([label, fn]) => (
              <button key={label} className="btn btn-demo" onClick={fn} data-demo={label}>
                {label}
              </button>
            ))
          ) : (
            <span className="text-[13px] text-orange-800">Trạng thái: {status}</span>
          )}
        </div>
      )}
    </div>
  );
}
