"use client";
import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/i18n";
import type { PaymentOrder } from "@/types";
import { formatMmSs } from "@/lib/format";

/** QR riêng cho giao dịch. Kiosk chỉ vẽ mã; ngân hàng báo tiền về cho Payment Gateway, không qua khách bấm nút. */
export function QRPayment({ order, secondsLeft, demo }: { order: PaymentOrder | null; secondsLeft: number | null; demo: boolean }) {
  const { t } = useT();
  return (
    <div className="flex flex-1 gap-9">
      <div className="flex w-[310px] flex-none flex-col items-center">
        <div className="flex h-[300px] w-[300px] items-center justify-center rounded-[20px] bg-white p-4 ring-2 ring-line">
          {order?.qrContent ? <QRCodeSVG value={order.qrContent} size={264} level="M" fgColor="#0B1F3A" /> : <div className="spin h-16 w-16 rounded-full border-[6px] border-line border-t-accent" />}
        </div>
        {demo && <div className="mt-2 text-center text-[13px] font-bold leading-tight text-orange-700">{t("pay.demoQr")}</div>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="text-[20px] leading-snug text-ink">{t("pay.qrHelp")}</p>
        {order && (
          <dl className="mt-4 grid grid-cols-[190px_1fr] gap-y-2 text-[20px]">
            <dt className="text-muted">{t("pay.bank")}</dt>
            <dd className="font-bold text-ink">{order.bankName}</dd>
            <dt className="text-muted">{t("pay.account")}</dt>
            <dd className="tabular font-bold text-ink">{order.accountNumber}</dd>
            <dt className="text-muted">{t("pay.accountName")}</dt>
            <dd className="font-bold text-ink">{order.accountName}</dd>
            <dt className="text-muted">{t("pay.content")}</dt>
            <dd className="font-bold text-accent">{order.transferContent}</dd>
          </dl>
        )}
        <div className="flex-1" />
        <div className="flex items-center justify-between rounded-2xl bg-surface px-6 py-3">
          <span className="text-[20px] text-muted">{t("pay.expires")}</span>
          <b className={`tabular text-[34px] ${secondsLeft !== null && secondsLeft < 60 ? "text-error" : "text-ink"}`}>{secondsLeft === null ? "--:--" : formatMmSs(secondsLeft)}</b>
        </div>
      </div>
    </div>
  );
}
