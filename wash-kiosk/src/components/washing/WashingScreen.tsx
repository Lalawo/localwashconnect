"use client";
import { useT } from "@/i18n";
import { useKioskStore } from "@/store/kiosk.store";
import type { KioskFlow } from "@/lib/kiosk-flow";
import { VehicleInfo } from "../anpr/VehicleInfo";
import { WashProgress } from "./WashProgress";
import { WashStages } from "./WashStages";
import { MachineStatus } from "./MachineStatus";
import { AlertIcon, StopIcon } from "../common/Icons";

/** STEP 04 – WASHING IN PROGRESS. Mọi số liệu lấy từ WashStatus của Wash Controller/MCU. */
export function WashingScreen({ flow }: { flow: KioskFlow }) {
  const { t, pick } = useT();
  const vehicle = useKioskStore((s) => s.vehicle)!;
  const service = useKioskStore((s) => s.selectedService)!;
  const wash = useKioskStore((s) => s.wash);
  const starting = !wash || wash.machineState === "STARTING";
  const vt = vehicle.vehicleType;

  return (
    <div className="flex h-full gap-10">
      <div className="card flex w-[580px] flex-none flex-col items-center px-9 py-7">
        <div className="text-[18px] font-bold tracking-[0.16em] text-accent">STEP 04 – {t("wash.title")}</div>
        <div className="mt-2 flex items-center gap-4">
          <h1 className="text-[36px] font-extrabold text-ink">{pick(service.serviceName, service.serviceNameEn)}</h1>
          <span className={`rounded-full px-4 py-1 text-[17px] font-extrabold tracking-wider text-white ${starting ? "bg-warning" : "bg-success"}`}>{starting ? "STARTING" : t("wash.running")}</span>
        </div>
        <div className="mt-5 flex-1">
          <WashProgress progress={wash?.progress ?? 0} remainingSeconds={wash?.remainingSeconds ?? service.durationMinutes * 60} starting={starting} />
        </div>
        {starting && <div className="mb-2 text-[20px] text-muted">{t("wash.starting")}</div>}
        <MachineStatus wash={wash} />
      </div>
      <div className="card flex min-h-0 min-w-0 flex-1 flex-col px-9 py-7">
        <div className="flex items-center justify-between">
          <div className="text-[18px] font-bold tracking-[0.14em] text-muted">{t("wash.stages").toUpperCase()}</div>
          <VehicleInfo vehicle={vehicle} compact />
        </div>
        <div className="mt-5 min-h-0 flex-1">
          <WashStages stages={wash?.stages ?? service.stagePreview.map((n, i) => ({ stageCode: "S" + i, stageName: n, status: "PENDING" as const }))} />
        </div>
        <div className="mt-4 flex items-center gap-5 rounded-2xl bg-warning-soft px-6 py-4 text-[20px] font-semibold text-amber-800">
          <AlertIcon size={30} className="flex-none" />
          <span className="flex-1">{vt === "2W" ? t("wash.safety2W") : t("wash.safety4W")}</span>
          <button className="btn h-[64px] min-h-0 flex-none bg-white px-6 text-[20px] text-error ring-2 ring-error/30" onClick={() => void flow.requestStop()}>
            <StopIcon size={24} /> {t("wash.stop")}
          </button>
        </div>
      </div>
    </div>
  );
}
