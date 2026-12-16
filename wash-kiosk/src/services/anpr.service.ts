import type { AnprAdapter } from "./adapters/types";
import type { ApiClient } from "./http/api-client";
import { poll } from "./http/api-client";
import type { VehicleRecognition } from "@/types";

/**
 * ANPR Engine qua Kiosk Backend. Camera gửi ảnh cho ANPR Engine; kiosk chỉ hỏi kết quả mới nhất của camera làn của mình.
 * POST /api/anpr/recognize { kioskId, cameraId } → { result: VehicleRecognition | null, status: "OK" | "NO_PLATE" | "CAMERA_OFFLINE" }
 */
export function createHttpAnprAdapter(api: ApiClient, kioskId: string, cameraId = "CAM-ENTRY-01"): AnprAdapter {
  return {
    watch({ onDetect, onFail }) {
      let lastAt = "";
      return poll(async () => {
        const r = await api.post<{ result: VehicleRecognition | null; status: "OK" | "NO_PLATE" | "CAMERA_OFFLINE" }>(
          "/api/anpr/recognize",
          { kioskId, cameraId },
        );
        if (r.status === "CAMERA_OFFLINE") return onFail("CAMERA_OFFLINE");
        if (r.status === "NO_PLATE") return onFail("NO_PLATE");
        if (r.result && r.result.detectedAt !== lastAt) {
          lastAt = r.result.detectedAt;
          onDetect(r.result);
        }
      }, 1500);
    },
  };
}
