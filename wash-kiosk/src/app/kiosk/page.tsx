"use client";
import { KioskProvider } from "@/hooks/KioskProvider";
import { KioskApp } from "@/components/KioskApp";

/** Một trang duy nhất; màn hình đổi theo trạng thái giao dịch (Transaction State Machine), không theo URL. */
export default function KioskPage() {
  return (
    <KioskProvider>
      <KioskApp />
    </KioskProvider>
  );
}
