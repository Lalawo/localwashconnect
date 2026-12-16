"use client";
import { useT } from "@/i18n";
import type { VehicleRecognition } from "@/types";

/** Trạng thái nhận diện (Đã nhận diện / Cần kiểm tra / Khách nhập). */
export function RecognitionStatus({ vehicle, lowConfidence }: { vehicle: VehicleRecognition; lowConfidence: boolean }) {
  const { t } = useT();
  const manual = vehicle.source !== "ANPR";
  return (
    <span
      className={`rounded-full px-4 py-1.5 text-[18px] font-bold ${
        manual ? "bg-accent-soft text-accent" : lowConfidence ? "bg-warning-soft text-amber-700" : "bg-success-soft text-success"
      }`}
      data-testid="recognition-status"
    >
      {manual ? t("anpr.manualSource") : lowConfidence ? t("anpr.checkPlate") : t("anpr.recognized")}
    </span>
  );
}

/** Biển số + độ tin cậy nhận diện. */
export function PlateRecognition({ vehicle, lowConfidence }: { vehicle: VehicleRecognition; lowConfidence: boolean }) {
  const { t } = useT();
  const pct = Math.round(vehicle.confidence * 100);
  const manual = vehicle.source !== "ANPR";
  const color = lowConfidence ? "bg-warning" : "bg-success";

  return (
    <div>
      <div className="vn-plate h-[100px] w-full text-[64px]" data-testid="plate">
        {vehicle.displayPlate}
      </div>
      {!manual && (
        <div className="mt-5">
          <div className="flex items-baseline justify-between text-[20px]">
            <span className="text-muted">{t("anpr.confidence")}</span>
            <b className={`tabular text-[28px] ${lowConfidence ? "text-amber-600" : "text-ink"}`}>{pct}%</b>
          </div>
          <div className="mt-2 h-3.5 overflow-hidden rounded-full bg-surface">
            <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
