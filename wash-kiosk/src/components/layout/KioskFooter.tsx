"use client";
import { kioskConfig } from "@/config/kiosk.config";
import { useT } from "@/i18n";
import { PhoneIcon, UserIcon } from "../common/Icons";

export function KioskFooter({ onCallStaff, demo }: { onCallStaff: () => void; demo: boolean }) {
  const { t } = useT();
  return (
    <footer className="flex h-[80px] items-center justify-between bg-navy px-14 text-white">
      <div className="flex items-center gap-4 text-[22px]">
        <PhoneIcon size={28} className="text-sky-300" />
        <span className="text-white/60">{t("app.hotline")}:</span>
        <b className="tabular text-[26px] tracking-wide">{kioskConfig.hotline}</b>
      </div>
      {demo ? (
        <div className="rounded-xl bg-orange-600 px-5 py-2 text-[17px] font-bold tracking-wider">{t("app.demoBanner")}</div>
      ) : (
        <div className="text-[18px] text-white/40">
          {t("app.kiosk")} {kioskConfig.kioskId} · {kioskConfig.washSiteId}
        </div>
      )}
      <div className="flex items-center gap-8">
        <span className="text-[17px] text-white/40">{t("app.poweredBy")}</span>
        <button onClick={onCallStaff} className="btn h-[60px] min-h-0 bg-white/10 px-6 text-[22px] text-white">
          <UserIcon size={26} /> {t("app.callStaff")}
        </button>
      </div>
    </footer>
  );
}
