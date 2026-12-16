"use client";
import { useEffect, useState } from "react";
import { useKioskStore } from "@/store/kiosk.store";
import { useKioskContext } from "./KioskProvider";

/** Bước 3: đếm ngược mã thanh toán và báo hết hạn. Chuyển bước chỉ khi adapter báo PAID (xem kiosk-flow). */
export function usePayment() {
  const { flow } = useKioskContext();
  const status = useKioskStore((s) => s.status);
  const order = useKioskStore((s) => s.paymentOrder);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (status !== "PAYMENT_PENDING" || !order) {
      setSecondsLeft(null);
      return;
    }
    const expires = Date.parse(order.expiresAt);
    const tick = () => {
      const left = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) void flow.paymentTimedOut();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [status, order, flow]);

  return { secondsLeft };
}
