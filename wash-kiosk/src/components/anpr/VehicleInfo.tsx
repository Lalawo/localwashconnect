"use client";
import { useT } from "@/i18n";
import type { VehicleProfile, VehicleRecognition } from "@/types";
import { VehicleIcon } from "../common/Icons";

/** Loại xe (2W/4W) và khách quen. compact = dải thông tin đầu các bước sau. */
export function VehicleInfo({ vehicle, profile, compact }: { vehicle: VehicleRecognition; profile?: VehicleProfile | null; compact?: boolean }) {
  const { t } = useT();
  const type = vehicle.vehicleType;
  if (compact) {
    return (
      <div className="flex items-center gap-5">
        <div className="vn-plate h-[60px] px-5 text-[32px]">{vehicle.displayPlate}</div>
        <div className="flex h-[60px] items-center gap-3 whitespace-nowrap rounded-2xl bg-accent-soft px-5 text-[22px] font-bold text-accent">
          <VehicleIcon type={type} size={32} />
          {type} – {t(`vehicle.${type}`)}
        </div>
        {profile?.customerDisplayName && (
          <div className="truncate text-[21px] text-muted">
            {t("anpr.welcomeBack")}, <b className="text-ink">{profile.customerDisplayName}</b>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-5">
      <div className="flex h-[76px] w-[76px] flex-none items-center justify-center rounded-2xl bg-accent-soft text-accent">
        <VehicleIcon type={type} size={48} />
      </div>
      <div className="min-w-0">
        <div className="text-[16px] font-bold tracking-[0.14em] text-muted">{t("vehicle.type").toUpperCase()}</div>
        <div className="text-[32px] font-extrabold leading-tight text-ink">{type === "UNKNOWN" ? t("vehicle.UNKNOWN") : `${type} – ${t(`vehicle.${type}`)}`}</div>
        {profile && (
          <div className="truncate text-[18px] text-muted">
            {t("anpr.welcomeBack")}
            {profile.customerDisplayName ? <>, <b className="text-ink">{profile.customerDisplayName}</b></> : null} · {t("anpr.visits", { n: profile.washCount + 1 })}
          </div>
        )}
      </div>
    </div>
  );
}
