"use client";
import { motion } from "framer-motion";
import { useT } from "@/i18n";
import type { WashService } from "@/types";
import { formatVnd } from "@/lib/format";
import { CheckIcon, ClockIcon, VehicleIcon } from "../common/Icons";

export function ServiceCard({ service, selected, onSelect }: { service: WashService; selected: boolean; onSelect: () => void }) {
  const { t, pick } = useT();
  const vt = service.vehicleTypes[0];
  return (
    <motion.button
      layout
      whileTap={{ scale: 0.98 }}
      onClick={onSelect}
      aria-pressed={selected}
      className={`card relative flex h-full flex-col overflow-hidden text-left transition ${selected ? "ring-[5px] ring-accent" : "ring-1 ring-line"}`}
    >
      <div className={`relative flex min-h-[112px] flex-none items-center px-7 py-4 ${selected ? "bg-accent text-white" : "bg-accent-soft text-accent"}`}>
        <VehicleIcon type={vt} size={60} />
        <div className="ml-5 min-w-0 pr-12">
          <div className="flex items-center gap-3">
            <span className={`text-[15px] font-bold tracking-[0.12em] ${selected ? "text-white/70" : "text-accent/70"}`}>{service.serviceCode}</span>
            {service.recommended && <span className="whitespace-nowrap rounded-full bg-warning px-3 py-0.5 text-[14px] font-extrabold tracking-wider text-white">{t("service.recommended")}</span>}
          </div>
          <div className={`text-[28px] font-extrabold leading-tight ${selected ? "text-white" : "text-ink"}`}>{pick(service.serviceName, service.serviceNameEn)}</div>
        </div>
        {selected && (
          <span className="absolute right-6 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-accent">
            <CheckIcon size={30} strokeWidth={3.2} />
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-7 pb-6 pt-5">
        <p className="text-[19px] leading-snug text-muted">{pick(service.description, service.descriptionEn)}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {service.stagePreview.map((s) => (
            <span key={s} className="rounded-lg bg-surface px-3 py-1 text-[16px] font-medium text-ink/80">
              {s}
            </span>
          ))}
        </div>
        <div className="flex-1" />
        <div className="mt-4 flex items-end justify-between gap-3">
          <span className="flex items-center gap-2 whitespace-nowrap text-[20px] text-muted">
            <ClockIcon size={24} /> {t("service.minutes", { n: service.durationMinutes })}
          </span>
          <span className="tabular whitespace-nowrap text-[40px] font-extrabold leading-none text-ink">{formatVnd(service.price)}</span>
        </div>
      </div>
    </motion.button>
  );
}
