"use client";
import { kioskConfig } from "@/config/kiosk.config";
import { useT } from "@/i18n";
import { UserIcon } from "./Icons";

export function StaffCallModal({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-navy/60" onClick={onClose}>
      <div className="card w-[760px] p-12 text-center" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-accent-soft text-accent">
          <UserIcon size={52} />
        </div>
        <h2 className="mt-6 text-[40px] font-extrabold text-ink">{t("staff.title")}</h2>
        <p className="mt-3 text-[24px] text-muted">{t("staff.text")}</p>
        <div className="tabular mt-3 text-[48px] font-extrabold text-accent">{kioskConfig.hotline}</div>
        <button className="btn btn-primary mt-8 w-[300px]" onClick={onClose}>
          {t("staff.close")}
        </button>
      </div>
    </div>
  );
}
