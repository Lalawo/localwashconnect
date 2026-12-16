"use client";
import { useT } from "@/i18n";
import { useKioskStore } from "@/store/kiosk.store";
import type { KioskFlow } from "@/lib/kiosk-flow";
import { OrderSummary } from "../service/OrderSummary";
import { PaymentSelector } from "./PaymentSelector";
import { PaymentStatus } from "./PaymentStatus";
import { QRPayment } from "./QRPayment";
import { CashPayment } from "./CashPayment";
import { ArrowLeftIcon } from "../common/Icons";

/** STEP 03 – PAYMENT. Chỉ chuyển bước khi Payment Engine xác nhận (xem usePayment / kiosk-flow). */
export function PaymentScreen({ flow, secondsLeft, demo }: { flow: KioskFlow; secondsLeft: number | null; demo: boolean }) {
  const { t } = useT();
  const vehicle = useKioskStore((s) => s.vehicle)!;
  const service = useKioskStore((s) => s.selectedService);
  const method = useKioskStore((s) => s.paymentMethod);
  const order = useKioskStore((s) => s.paymentOrder);
  const status = useKioskStore((s) => s.paymentStatus);
  const received = useKioskStore((s) => s.amountReceived);
  const tx = useKioskStore((s) => s.transaction);
  const locked = received > 0;

  return (
    <div className="flex h-full gap-10">
      <div className="w-[500px] flex-none">
        <OrderSummary vehicle={vehicle} service={service}>
          <div className="flex-1" />
          <div className="mb-1 text-[16px] text-muted tabular">#{tx?.transactionId}</div>
          <button className="btn btn-ghost w-full" disabled={locked} onClick={() => void flow.cancelPayment()}>
            <ArrowLeftIcon size={26} /> {t("app.back")}
          </button>
        </OrderSummary>
      </div>
      <div className="card flex min-h-0 min-w-0 flex-1 flex-col px-10 py-8">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[20px] font-bold tracking-[0.16em] text-accent">STEP 03 – PAYMENT</div>
            <h1 className="mt-1 text-[34px] font-extrabold leading-tight text-ink">{t("pay.title")}</h1>
          </div>
          <PaymentStatus status={status} />
        </div>
        <div className="mt-5">
          <PaymentSelector methods={["QR", "CASH"]} selected={method} locked={locked} onChange={(m) => void flow.choosePaymentMethod(m)} />
          {locked && <div className="mt-2 text-[17px] text-muted">{t("pay.locked")}</div>}
        </div>
        <div className="mt-6 flex min-h-0 flex-1">
          {method === "CASH" ? (
            <CashPayment order={order} amount={tx?.amount ?? 0} received={received} secondsLeft={secondsLeft} />
          ) : (
            <QRPayment order={order} secondsLeft={secondsLeft} demo={demo} />
          )}
        </div>
        <div className="mt-4 text-center text-[18px] text-muted">{t("pay.autoNext")}</div>
      </div>
    </div>
  );
}
