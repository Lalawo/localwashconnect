"use client";
import { useT } from "@/i18n";
import type { VehicleRecognition } from "@/types";
import { CameraIcon } from "../common/Icons";

/**
 * Hình từ camera làn vào. Ở bản live, imageUrl là ảnh chụp ANPR Engine trả về (hoặc luồng MJPEG của Kiosk Local Service).
 * Khi chưa có xe: khung quét với đường quét chạy.
 */
export function CameraPreview({ vehicle, scanning, cameraId }: { vehicle: VehicleRecognition | null; scanning: boolean; cameraId: string }) {
  const { t } = useT();
  return (
    <div className="relative h-full overflow-hidden rounded-[24px] bg-[#0a1424]">
      {vehicle?.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={vehicle.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_70%,#1d3557_0%,#0a1424_70%)]">
          <div className="absolute bottom-0 left-0 right-0 h-[38%] bg-[linear-gradient(180deg,#14233a,#0d1828)]" />
          <div className="absolute bottom-[12%] left-1/2 h-[6px] w-[60%] -translate-x-1/2 rounded bg-yellow-400/70" />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white/40">
            <CameraIcon size={96} strokeWidth={1.4} />
          </div>
        </div>
      )}

      {/* Góc khung ngắm */}
      {["left-6 top-6 border-l-4 border-t-4", "right-6 top-6 border-r-4 border-t-4", "bottom-6 left-6 border-b-4 border-l-4", "bottom-6 right-6 border-b-4 border-r-4"].map((c) => (
        <div key={c} className={`absolute h-16 w-16 rounded-md border-sky-300/80 ${c}`} />
      ))}
      {scanning && <div className="scan-line" />}

      <div className="absolute left-10 top-10 flex items-center gap-3 rounded-full bg-black/55 px-5 py-2.5 text-[18px] font-bold text-white">
        <span className="pulse-dot h-3 w-3 rounded-full bg-red-500" />
        {t("anpr.live")} · {cameraId}
      </div>
      {scanning && (
        <div className="absolute bottom-10 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-8 py-3 text-[24px] font-semibold text-white">
          {t("anpr.scanning")}
        </div>
      )}
      {vehicle && !scanning && (
        <div className="absolute bottom-10 left-10 rounded-xl bg-black/60 px-5 py-2 text-[18px] text-white/80 tabular">
          {new Date(vehicle.detectedAt).toLocaleTimeString("vi-VN")} · {vehicle.source}
        </div>
      )}
    </div>
  );
}
