"use client";
import { useEffect, useState } from "react";
import { kioskConfig } from "@/config/kiosk.config";
import { kioskStore, useKioskStore } from "@/store/kiosk.store";
import { useT } from "@/i18n";
import { DropIcon } from "../common/Icons";

/** Header: logo, tên trạm, đồng hồ, chọn ngôn ngữ VI | EN. */
export function KioskHeader() {
  const { t, lang } = useT();
  const [time, setTime] = useState("");
  useEffect(() => {
    const f = () => setTime(new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }));
    f();
    const id = setInterval(f, 10_000);
    return () => clearInterval(id);
  }, []);
  const setLanguage = useKioskStore((s) => s.setLanguage);

  return (
    <header className="flex h-[100px] items-center justify-between bg-navy px-14 text-white">
      <div className="flex items-center gap-5">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-sky-300">
          <DropIcon size={38} />
        </div>
        <div>
          <div className="text-[34px] font-extrabold leading-none tracking-wide">{t("app.brand")}</div>
          <div className="mt-1.5 text-[20px] text-white/60">{kioskConfig.siteName}</div>
        </div>
      </div>
      <div className="flex items-center gap-8">
        <div className="tabular text-[30px] font-semibold text-white/80">{time}</div>
        <div className="flex rounded-2xl bg-white/10 p-1.5" role="group" aria-label={t("app.language")}>
          {(["vi", "en"] as const).map((l) => (
            <button
              key={l}
              onClick={() => {
                setLanguage(l);
                kioskStore.getState().touch();
              }}
              className={`h-[60px] min-w-[84px] rounded-xl text-[22px] font-bold transition ${lang === l ? "bg-white text-navy" : "text-white/70"}`}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
