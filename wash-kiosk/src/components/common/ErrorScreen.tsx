"use client";
import { kioskConfig } from "@/config/kiosk.config";
import { useT } from "@/i18n";
import { useKioskStore } from "@/store/kiosk.store";
import type { KioskFlow } from "@/lib/kiosk-flow";
import { moneyAtStake } from "@/lib/state-machine";
import { formatVnd } from "@/lib/format";
import { AlertIcon, PhoneIcon, UserIcon } from "./Icons";

/** Ngoại lệ: Payment Failed/Timeout, Machine Error, Wash Interrupted, Refund Pending. */
export function ErrorScreen({ flow, resetIn, onCallStaff }: { flow: KioskFlow; resetIn: number | null; onCallStaff: () => void }) {
  const { t } = useT();
  const status = useKioskStore((s) => s.status);
  const error = useKioskStore((s) => s.error);
  const tx = useKioskStore((s) => s.transaction);
  const vehicle = useKioskStore((s) => s.vehicle);
  const paid = moneyAtStake(status);
  const kind = error?.status ?? "PAYMENT_FAILED";
  const title = t(`err.${error?.cause ?? kind}`);

  return (
    <div className="flex h-full items-center justify-center">
      <div className="card flex w-[1100px] flex-col items-center p-14 text-center">
        <div className={`flex h-32 w-32 items-center justify-center rounded-full ${paid ? "bg-error-soft text-error" : "bg-warning-soft text-warning"}`}>
          <AlertIcon size={68} />
        </div>
        <h1 className="mt-7 text-[48px] font-extrabold text-ink">{title}</h1>
        <p className="mt-4 max-w-[860px] text-[26px] leading-relaxed text-muted">
          {paid ? t("err.refund", { amount: formatVnd(tx?.amount ?? 0), plate: vehicle?.displayPlate ?? "" }) : t("err.noCharge")}
        </p>
        {paid && <div className="mt-6 rounded-full bg-warning-soft px-6 py-2.5 text-[20px] font-extrabold tracking-wider text-amber-700">REFUND PENDING</div>}
        <div className="mt-7 flex gap-10 text-[20px] text-muted">
          {tx && (
            <span>
              {t("done.txId")}: <b className="tabular text-ink">{tx.transactionId}</b>
            </span>
          )}
          {error?.code && (
            <span>
              {t("err.code")}: <b className="text-ink">{error.code}</b>
            </span>
          )}
          <span className="flex items-center gap-2">
            <PhoneIcon size={22} /> <b className="text-ink">{kioskConfig.hotline}</b>
          </span>
        </div>
        <div className="mt-10 flex gap-5">
          <button className="btn btn-secondary" onClick={onCallStaff}>
            <UserIcon size={26} /> {t("app.callStaff")}
          </button>
          <button className="btn btn-primary btn-xl" onClick={() => flow.reset()}>
            {t("err.home")}
          </button>
        </div>
        {resetIn !== null && <div className="mt-5 text-[18px] text-muted">{t("err.reset", { s: resetIn })}</div>}
      </div>
    </div>
  );
}
