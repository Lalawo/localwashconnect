"use client";
import { useT } from "@/i18n";
import type { PaymentMethod } from "@/types";
import { CashIcon, QrIcon } from "../common/Icons";

export function PaymentSelector({ methods, selected, locked, onChange }: { methods: PaymentMethod[]; selected: PaymentMethod | null; locked: boolean; onChange: (m: PaymentMethod) => void }) {
  const { t } = useT();
  const meta = { QR: { icon: <QrIcon size={44} />, title: t("pay.qr"), sub: t("pay.qrSub") }, CASH: { icon: <CashIcon size={44} />, title: t("pay.cash"), sub: t("pay.cashSub") } };
  return (
    <div className="grid grid-cols-2 gap-5">
      {methods.map((m) => {
        const on = selected === m;
        return (
          <button
            key={m}
            disabled={locked && !on}
            onClick={() => onChange(m)}
            aria-pressed={on}
            className={`flex h-[96px] items-center gap-5 rounded-[20px] px-7 text-left transition disabled:opacity-40 ${on ? "bg-accent text-white shadow-lg" : "bg-white text-ink ring-2 ring-line"}`}
          >
            <span className={`flex h-[64px] w-[64px] flex-none items-center justify-center rounded-2xl ${on ? "bg-white/15" : "bg-accent-soft text-accent"}`}>{meta[m].icon}</span>
            <span>
              <span className="block text-[26px] font-extrabold leading-tight">{meta[m].title}</span>
              <span className={`block text-[18px] ${on ? "text-white/75" : "text-muted"}`}>{meta[m].sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
