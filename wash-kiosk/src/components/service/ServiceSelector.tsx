"use client";
import { useT } from "@/i18n";
import { useKioskStore } from "@/store/kiosk.store";
import type { KioskFlow } from "@/lib/kiosk-flow";
import { VehicleInfo } from "../anpr/VehicleInfo";
import { ServiceCard } from "./ServiceCard";
import { OrderSummary } from "./OrderSummary";
import { ArrowLeftIcon, ArrowRightIcon } from "../common/Icons";

/** STEP 02 – SELECT SERVICE: gói lọc theo loại xe, lấy từ Wash Management Platform. */
export function ServiceSelector({ flow }: { flow: KioskFlow }) {
  const { t } = useT();
  const vehicle = useKioskStore((s) => s.vehicle)!;
  const profile = useKioskStore((s) => s.profile);
  const services = useKioskStore((s) => s.services);
  const loading = useKioskStore((s) => s.servicesLoading);
  const selected = useKioskStore((s) => s.selectedService);
  const backToVehicle = useKioskStore((s) => s.backToVehicle);
  const vt = vehicle.vehicleType === "UNKNOWN" ? "4W" : vehicle.vehicleType;
  const cols = services.length >= 3 ? "grid-cols-3" : "grid-cols-2";

  return (
    <div className="flex h-full gap-10">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[20px] font-bold tracking-[0.16em] text-accent">STEP 02 – SELECT SERVICE</div>
            <h1 className="mt-1 text-[36px] font-extrabold leading-tight text-ink">{t("service.title", { type: t(`vehicle.${vt}`).toLowerCase() })}</h1>
          </div>
          <span className="text-[19px] text-muted">{t("service.subtitle")}</span>
        </div>
        <div className="mt-4">
          <VehicleInfo vehicle={vehicle} profile={profile} compact />
        </div>
        <div className={`mt-6 grid min-h-0 flex-1 gap-6 ${cols}`}>
          {loading && <div className="col-span-full flex items-center justify-center text-[26px] text-muted">{t("service.loading")}</div>}
          {!loading && services.length === 0 && <div className="col-span-full flex items-center justify-center text-[26px] text-error">{t("service.empty")}</div>}
          {services.map((s) => (
            <ServiceCard key={s.id} service={s} selected={selected?.id === s.id} onSelect={() => flow.selectService(s)} />
          ))}
        </div>
      </div>
      <div className="w-[500px] flex-none">
        <OrderSummary vehicle={vehicle} service={selected}>
          <div className="flex-1" />
          {!selected && <div className="mb-2 text-center text-[18px] text-muted">{t("service.pick")}</div>}
          <button className="btn btn-primary btn-xl w-full whitespace-nowrap px-6 text-[27px]" disabled={!selected} onClick={() => void flow.proceedToPayment()}>
            {t("service.toPayment")} <ArrowRightIcon size={32} />
          </button>
          <button className="btn btn-ghost mt-1 w-full" onClick={backToVehicle}>
            <ArrowLeftIcon size={26} /> {t("app.back")}
          </button>
        </OrderSummary>
      </div>
    </div>
  );
}
