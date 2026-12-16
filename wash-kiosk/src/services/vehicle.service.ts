import type { VehicleAdapter } from "./adapters/types";
import { ApiError, type ApiClient } from "./http/api-client";
import type { VehicleProfile } from "@/types";

/** GET /api/vehicles/{plate} → VehicleProfile (404 = xe chưa có trên hệ thống). */
export function createHttpVehicleAdapter(api: ApiClient): VehicleAdapter {
  return {
    async lookup(plate) {
      try {
        return await api.get<VehicleProfile>("/api/vehicles/" + encodeURIComponent(plate));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
  };
}
