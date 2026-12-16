"use client";
import { useT } from "@/i18n";
import type { WashStatus } from "@/types";

/** Trạng thái bộ điều khiển máy rửa (MCU) do Kiosk Local Service báo. */
export function MachineStatus({ wash }: { wash: WashStatus | null }) {
  const { t } = useT();
  const online = wash?.controllerOnline ?? true;
  return (
    <div className="w-full rounded-2xl bg-surface px-6 py-3.5 text-[18px]">
      <div className="flex items-center justify-between">
        <span className="font-bold tracking-[0.1em] text-muted">{t("wash.machine").toUpperCase()}</span>
        <span className="flex items-center gap-2.5">
          <span className={`h-3.5 w-3.5 rounded-full ${online ? "pulse-dot bg-success" : "bg-error"}`} />
          <b className="text-ink">{online ? t("wash.online") : t("wash.offline")}</b>
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between text-muted">
        <span>
          {t("wash.bay")}: <b className="text-ink">{wash?.bayId ?? "—"}</b>
        </span>
        <span className="tabular">{wash?.programId}</span>
      </div>
      <div className="mt-1 text-[15px] text-muted">{t("wash.source")}</div>
    </div>
  );
}
