"use client";
import { useT } from "@/i18n";
import type { VehicleRecognition, WashService } from "@/types";
import { formatVnd } from "@/lib/format";

/** ORDER SUMMARY: dùng ở bước chọn dịch vụ và thanh toán. */
export function OrderSummary({ vehicle, service, children }: { vehicle: VehicleRecognition; service: WashService | null; children?: React.ReactNode }) {
  const { t, pick } = useT();
  const rows: [string, React.ReactNode][] = [
    [t("vehicle.plate"), <span key="p" className="vn-plate h-[48px] px-3 text-[26px]">{vehicle.displayPlate}</span>],
    [t("vehicle.type"), vehicle.vehicleType === "UNKNOWN" ? "—" : `${vehicle.vehicleType} – ${t(`vehicle.${vehicle.vehicleType}`)}`],
    [t("order.service"), service ? pick(service.serviceName, service.serviceNameEn) : "—"],
    [t("order.duration"), service ? t("service.minutes", { n: service.durationMinutes }) : "—"],
  ];
  return (
    <div className="card flex h-full flex-col px-9 py-8">
      <div className="text-[18px] font-bold tracking-[0.14em] text-muted">{t("order.summary")}</div>
      <dl className="mt-3 divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 py-[13px]">
            <dt className="whitespace-nowrap text-[20px] text-muted">{k}</dt>
            <dd className="text-right text-[24px] font-bold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 rounded-2xl bg-navy px-7 py-5 text-white">
        <div className="text-[17px] font-bold tracking-[0.14em] text-white/60">{t("order.total")}</div>
        <div className="tabular mt-1 text-[52px] font-extrabold leading-none" data-testid="total">
          {service ? formatVnd(service.price) : "—"}
        </div>
      </div>
      {children}
    </div>
  );
}
