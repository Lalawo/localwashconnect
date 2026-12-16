"use client";
import { useT } from "@/i18n";
import type { PaymentStatus as Status } from "@/types";
import { CheckIcon } from "../common/Icons";

export function PaymentStatus({ status }: { status: Status }) {
  const { t } = useT();
  if (status === "PAID")
    return (
      <div className="flex items-center gap-3 rounded-full bg-success-soft px-6 py-3 text-[20px] font-extrabold tracking-wider text-success">
        <CheckIcon size={26} strokeWidth={3} /> {t("pay.paid")}
      </div>
    );
  return (
    <div className="flex items-center gap-3 rounded-full bg-warning-soft px-6 py-3 text-[20px] font-extrabold tracking-wider text-amber-700" data-testid="payment-status">
      <span className="pulse-dot h-3.5 w-3.5 rounded-full bg-warning" />
      {status === "CREATING" ? t("pay.creating") : t("pay.awaiting")}
    </div>
  );
}
