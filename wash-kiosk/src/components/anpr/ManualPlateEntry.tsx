"use client";
import { useState } from "react";
import { motion } from "framer-motion";
import { useT } from "@/i18n";
import type { KnownVehicleType, VehicleType } from "@/types";
import { displayPlate, isValidPlate, normalizePlate } from "@/lib/format";
import { VehicleIcon } from "../common/Icons";

const ROWS = ["1234567890", "ABCDEFGHKL", "MNPRSTUVXYZ"];

/** Nhập/sửa biển số bằng bàn phím trên màn hình và chọn loại xe. */
export function ManualPlateEntry({
  initialPlate,
  initialType,
  onDone,
  onCancel,
}: {
  initialPlate?: string;
  initialType?: VehicleType;
  onDone: (plate: string, type: KnownVehicleType) => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [plate, setPlate] = useState(normalizePlate(initialPlate ?? ""));
  const [type, setType] = useState<KnownVehicleType | null>(initialType && initialType !== "UNKNOWN" ? initialType : null);
  const ok = isValidPlate(plate) && !!type;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 z-30 flex items-center justify-center bg-navy/60 p-10">
      <motion.div initial={{ y: 30 }} animate={{ y: 0 }} className="card w-[1180px] p-12">
        <h2 className="text-[40px] font-extrabold text-ink">{t("anpr.manualTitle")}</h2>
        <div className="mt-6 flex items-center gap-8">
          <div className="vn-plate h-[110px] min-w-[480px] px-8 text-[64px]">{plate ? displayPlate(plate) : <span className="text-[28px] font-medium tracking-normal text-muted">{t("anpr.manualHint")}</span>}</div>
          <div className="flex gap-4">
            {(["2W", "4W"] as const).map((vt) => (
              <button
                key={vt}
                onClick={() => setType(vt)}
                className={`btn h-[110px] w-[250px] flex-col gap-1 whitespace-nowrap px-4 text-[22px] ${type === vt ? "bg-accent text-white" : "btn-secondary"}`}
                data-vehicle={vt}
              >
                <VehicleIcon type={vt} size={44} />
                {vt} – {t(`vehicle.${vt}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-8 space-y-3">
          {ROWS.map((r) => (
            <div key={r} className="flex justify-center gap-3">
              {r.split("").map((c) => (
                <button key={c} onClick={() => setPlate((p) => (p.length < 10 ? p + c : p))} className="btn btn-secondary h-[70px] w-[92px] px-0 text-[30px]">
                  {c}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="mt-8 flex justify-between">
          <div className="flex gap-4">
            <button onClick={onCancel} className="btn btn-ghost">{t("app.back")}</button>
            <button onClick={() => setPlate((p) => p.slice(0, -1))} className="btn btn-secondary">⌫ {t("anpr.delete")}</button>
          </div>
          <button disabled={!ok} onClick={() => type && onDone(plate, type)} className="btn btn-primary btn-xl">
            {t("anpr.manualDone")}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
