"use client";
import { useT } from "@/i18n";
import type { PaymentOrder } from "@/types";
import { formatMmSs, formatVnd } from "@/lib/format";
import { CashIcon } from "../common/Icons";

/** Tiền mặt qua bộ nhận tiền giấy (đếm từng tờ) hoặc nhân viên xác nhận đã thu. */
export function CashPayment({ order, amount, received, secondsLeft }: { order: PaymentOrder | null; amount: number; received: number; secondsLeft: number | null }) {
  const { t } = useT();
  const remaining = Math.max(0, amount - received);
  const pct = Math.min(100, (received / amount) * 100);
  return (
    <div className="flex flex-1 gap-9">
      <div className="flex w-[330px] flex-none flex-col items-center justify-center rounded-[20px] bg-navy p-6 text-white">
        <CashIcon size={56} className="text-emerald-300" />
        <div className="mt-4 text-[20px] text-white/60">{t("pay.cashInserted")}</div>
        <div className="tabular text-[52px] font-extrabold leading-tight" data-testid="cash-received">{formatVnd(received)}</div>
        <div className="mt-4 h-4 w-full overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className={`mt-3 text-center text-[21px] font-bold ${remaining ? "text-amber-300" : "text-emerald-300"}`}>
          {remaining ? `${t("pay.cashRemaining")}: ${formatVnd(remaining)}` : t("pay.cashEnough")}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="text-[20px] leading-snug text-ink">{t("pay.cashHelp")}</p>
        <p className="mt-2 text-[18px] text-muted">{t("pay.cashNotes")}</p>
        {order?.staffCode && (
          <div className="mt-4 rounded-2xl bg-surface px-6 py-3">
            <div className="text-[19px] text-muted">{t("pay.staffCode")}</div>
            <div className="tabular text-[40px] font-extrabold tracking-[0.2em] text-accent">{order.staffCode}</div>
          </div>
        )}
        <div className="flex-1" />
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-surface px-6 py-3">
          <span className="text-[20px] text-muted">{t("pay.expires")}</span>
          <b className="tabular text-[34px] text-ink">{secondsLeft === null ? "--:--" : formatMmSs(secondsLeft)}</b>
        </div>
      </div>
    </div>
  );
}
