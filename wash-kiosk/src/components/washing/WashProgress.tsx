"use client";
import { useT } from "@/i18n";
import { formatMmSs } from "@/lib/format";

/** Vòng tiến trình. progress và remainingSeconds lấy nguyên từ MCU. */
export function WashProgress({ progress, remainingSeconds, starting }: { progress: number; remainingSeconds: number; starting: boolean }) {
  const { t } = useT();
  const r = 124;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, progress));
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-[290px] w-[290px]">
        <svg viewBox="0 0 290 290" className="h-full w-full -rotate-90">
          <circle cx="145" cy="145" r={r} fill="none" stroke="#e6edf6" strokeWidth="22" />
          <circle cx="145" cy="145" r={r} fill="none" stroke="var(--accent)" strokeWidth="22" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ transition: "stroke-dashoffset .6s linear" }} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {starting ? <div className="spin h-16 w-16 rounded-full border-[6px] border-line border-t-accent" /> : <div className="tabular text-[80px] font-extrabold leading-none text-ink" data-testid="wash-progress">{pct}%</div>}
        </div>
      </div>
      <div className="mt-4 text-[19px] text-muted">{t("wash.remaining")}</div>
      <div className="tabular text-[54px] font-extrabold leading-tight text-ink">{formatMmSs(remainingSeconds)}</div>
    </div>
  );
}
