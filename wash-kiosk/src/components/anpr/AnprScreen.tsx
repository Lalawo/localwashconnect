"use client";
import { useState } from "react";
import { motion } from "framer-motion";
import { useT } from "@/i18n";
import { useKioskStore } from "@/store/kiosk.store";
import type { KioskFlow } from "@/lib/kiosk-flow";
import { CameraPreview } from "./CameraPreview";
import { PlateRecognition, RecognitionStatus } from "./PlateRecognition";
import { VehicleInfo } from "./VehicleInfo";
import { ManualPlateEntry } from "./ManualPlateEntry";
import { AlertIcon, ArrowRightIcon, KeyboardIcon, UserIcon, VehicleIcon } from "../common/Icons";

/** STEP 01 – VEHICLE DETECTION: chờ xe, kết quả nhận diện, hoặc không nhận diện được. */
export function AnprScreen({ flow, autoConfirmIn, lowConfidence, onCallStaff }: { flow: KioskFlow; autoConfirmIn: number | null; lowConfidence: boolean; onCallStaff: () => void }) {
  const { t } = useT();
  const status = useKioskStore((s) => s.status);
  const vehicle = useKioskStore((s) => s.vehicle);
  const profile = useKioskStore((s) => s.profile);
  const [manual, setManual] = useState(false);
  const failed = status === "ANPR_FAILED";
  const detected = status === "VEHICLE_DETECTED" && !!vehicle;

  return (
    <div className="flex h-full gap-10">
      <div className="w-[1000px] flex-none">
        <CameraPreview vehicle={detected ? vehicle : null} scanning={!detected && !failed} cameraId={vehicle?.cameraId ?? "CAM-ENTRY-01"} />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="text-[20px] font-bold tracking-[0.16em] text-accent">STEP 01 – VEHICLE DETECTION</div>
        <h1 className="mt-1 text-[38px] font-extrabold leading-tight text-ink">{t("anpr.welcome")}</h1>

        {detected && vehicle ? (
          <motion.div key={vehicle.detectedAt} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} className="card mt-5 flex min-h-0 flex-1 flex-col px-9 py-7">
            <div className="flex items-center justify-between">
              <div className="text-[17px] font-bold tracking-[0.14em] text-muted">{t("anpr.result")}</div>
              <RecognitionStatus vehicle={vehicle} lowConfidence={lowConfidence} />
            </div>
            <div className="mt-4">
              <PlateRecognition vehicle={vehicle} lowConfidence={lowConfidence} />
            </div>
            <div className="my-5 h-px bg-line" />
            {vehicle.vehicleType === "UNKNOWN" ? (
              <div>
                <div className="text-[22px] font-semibold text-amber-600">{t("anpr.chooseType")}</div>
                <div className="mt-3 flex gap-4">
                  {(["2W", "4W"] as const).map((vt) => (
                    <button key={vt} className="btn btn-secondary h-[84px] flex-1 text-[24px]" onClick={() => void flow.enterPlateManually(vehicle.plateNumber, vt)}>
                      <VehicleIcon type={vt} size={40} /> {vt} – {t(`vehicle.${vt}`)}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <VehicleInfo vehicle={vehicle} profile={profile} />
            )}
            <div className="min-h-4 flex-1" />
            <div className="text-[21px] font-semibold text-ink">{t("anpr.confirmQuestion")}</div>
            <div className="mt-3 flex gap-4">
              <button className="btn btn-secondary flex-none px-6" onClick={() => setManual(true)}>
                <KeyboardIcon size={28} /> {t("anpr.fixPlate")}
              </button>
              <button className="btn btn-primary btn-xl flex-1 whitespace-nowrap px-6" disabled={vehicle.vehicleType === "UNKNOWN"} onClick={() => void flow.confirmVehicle()}>
                {t("anpr.continue")} <ArrowRightIcon size={34} />
              </button>
            </div>
            {autoConfirmIn !== null && <div className="mt-2 text-center text-[18px] text-muted">{t("anpr.autoConfirm", { s: autoConfirmIn })}</div>}
          </motion.div>
        ) : failed ? (
          <div className="card mt-5 flex min-h-0 flex-1 flex-col items-center justify-center p-10 text-center">
            <div className="flex h-28 w-28 items-center justify-center rounded-full bg-warning-soft text-warning">
              <AlertIcon size={60} />
            </div>
            <h2 className="mt-6 text-[36px] font-extrabold text-ink">{t("anpr.failTitle")}</h2>
            <p className="mt-3 max-w-[620px] text-[22px] leading-relaxed text-muted">{t("anpr.failText")}</p>
            <div className="mt-10 flex w-full flex-col gap-4">
              <button className="btn btn-primary btn-xl" onClick={() => setManual(true)}>
                <KeyboardIcon size={34} /> {t("anpr.manual")}
              </button>
              <button className="btn btn-secondary" onClick={onCallStaff}>
                <UserIcon size={28} /> {t("app.callStaff")}
              </button>
            </div>
          </div>
        ) : (
          <div className="card mt-5 flex min-h-0 flex-1 flex-col items-center justify-center p-10 text-center">
            <div className="soft-pulse flex h-32 w-32 flex-none items-center justify-center rounded-full bg-accent-soft text-accent">
              <VehicleIcon type="4W" size={84} />
            </div>
            <h2 className="mt-7 text-[36px] font-extrabold text-ink">{t("anpr.waitingTitle")}</h2>
            <p className="mt-4 max-w-[640px] text-[23px] leading-relaxed text-muted">{t("anpr.waitingText")}</p>
            <div className="mt-8 flex items-center gap-4 text-[22px] font-semibold text-accent">
              <span className="pulse-dot h-4 w-4 rounded-full bg-accent" /> {t("anpr.scanning")}
            </div>
            <button className="btn btn-ghost mt-6" onClick={() => setManual(true)}>
              <KeyboardIcon size={28} /> {t("anpr.manual")}
            </button>
          </div>
        )}
      </div>

      {manual && (
        <ManualPlateEntry
          initialPlate={vehicle?.plateNumber}
          initialType={vehicle?.vehicleType}
          onCancel={() => setManual(false)}
          onDone={(plate, type) => {
            setManual(false);
            void flow.enterPlateManually(plate, type);
          }}
        />
      )}
    </div>
  );
}
