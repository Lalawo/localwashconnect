import type { ServicePackageAdapter } from "./adapters/types";
import type { ApiClient } from "./http/api-client";
import type { WashService } from "@/types";

/**
 * GET /api/wash-services?siteId=&kioskId=&vehicleType= → WashService[]
 * Danh sách luôn lấy từ Wash Management Platform. Kiosk lọc lại lần nữa theo loại xe và isActive cho chắc.
 */
export function createHttpServicePackageAdapter(api: ApiClient): ServicePackageAdapter {
  return {
    async list({ washSiteId, kioskId, vehicleType }) {
      const q = new URLSearchParams({ siteId: washSiteId, kioskId, vehicleType });
      const list = await api.get<WashService[]>("/api/wash-services?" + q.toString());
      return filterServices(list, vehicleType);
    },
  };
}

/** Chỉ gói đang bán cho đúng loại xe, theo thứ tự cấu hình rồi theo giá. */
export function filterServices(list: WashService[], vehicleType: "2W" | "4W"): WashService[] {
  return list
    .filter((s) => s.isActive && s.vehicleTypes.includes(vehicleType))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.price - b.price);
}
