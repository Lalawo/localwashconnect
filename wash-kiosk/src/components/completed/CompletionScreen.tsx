"use client";
import { motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/i18n";
import { useKioskStore } from "@/store/kiosk.store";
import { formatVnd } from "@/lib/format";
import { CheckIcon } from "../common/Icons";

/** STEP 05 – COMPLETED: thông báo hoàn tất, tóm tắt giao dịch, tự về màn hình chờ. */
export function CompletionScreen({ resetIn, onFinish }: { resetIn: number | null; onFinish: () => void }) {
  const { t, pick } = useT();
  const vehicle = useKioskStore((s) => s.vehicle)!;
  const tx = useKioskStore((s) => s.transaction);
  const service = useKioskStore((s) => s.selectedService)!;
  const method = useKioskStore((s) => s.paymentMethod);
  const vt = vehicle.vehicleType === "UNKNOWN" ? "4W" : vehicle.vehicleType;
  const receiptUrl = `https://receipt.wash.example/r/${tx?.transactionId ?? ""}`;

  return (
    <div className="flex h-full gap-10">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <motion.div
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 14 }}
          className="flex h-[150px] w-[150px] flex-none items-center justify-center rounded-full bg-success text-white shadow-[0_0_0_20px_#dcfce7]"
        >
          <CheckIcon size={92} strokeWidth={3} />
        </motion.div>
        <div className="mt-9 text-[19px] font-bold tracking-[0.16em] text-success">STEP 05 – COMPLETED</div>
        <h1 className="mt-1 text-[64px] font-extrabold leading-tight text-ink">{t("done.title")}</h1>
        <p className="mt-1 text-[28px] text-muted">{t("done.thanks")}</p>
        <div className="vn-plate mt-6 h-[96px] px-10 text-[58px]">{vehicle.displayPlate}</div>
        <div className="mt-4 text-[30px] font-bold text-ink">
          {pick(service.serviceName, service.serviceNameEn)} – {vt} {t(`vehicle.${vt}`)}
        </div>
        <div className="mt-5 text-[23px] font-semibold text-accent">{t("done.driveOut")}</div>
      </div>

      <div className="card flex w-[580px] flex-none flex-col px-9 py-7">
        <div className="flex items-center gap-3 self-start rounded-full bg-success-soft px-5 py-2.5 text-[21px] font-extrabold text-success">
          <CheckIcon size={26} strokeWidth={3} /> {t("done.success")}
        </div>
        <dl className="mt-3 divide-y divide-line text-[20px]">
          {[
            [t("done.amount"), <b key="a" className="tabular text-[28px] text-ink">{formatVnd(tx?.amount ?? service.price)}</b>],
            [t("done.method"), method === "CASH" ? t("pay.cash") : t("pay.qr")],
            [t("done.txId"), <span key="id" className="tabular text-[19px]">{tx?.transactionId}</span>],
            [t("done.time"), tx?.completedAt ? new Date(tx.completedAt).toLocaleString("vi-VN") : "—"],
          ].map(([k, v], i) => (
            <div key={i} className="flex items-center justify-between py-3">
              <dt className="text-muted">{k}</dt>
              <dd className="font-bold text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-3 flex items-center gap-6 rounded-2xl bg-surface p-4">
          <div className="rounded-xl bg-white p-2.5">
            <QRCodeSVG value={receiptUrl} size={96} fgColor="#0B1F3A" />
          </div>
          <span className="text-[20px] text-muted">{t("done.receipt")}</span>
        </div>
        <div className="flex-1" />
        <div className="mt-3 rounded-2xl bg-navy py-4 text-center text-[24px] font-extrabold tracking-wide text-white">{t("done.bye")}</div>
        <button className="btn btn-primary mt-3 w-full" onClick={onFinish}>
          {t("done.finish")}
        </button>
        {resetIn !== null && <div className="mt-2 text-center text-[17px] text-muted">{t("done.reset", { s: resetIn })}</div>}
      </div>
    </div>
  );
}
