import { kioskConfig } from "@/config/kiosk.config";
import type { KioskServices } from "./adapters/types";
import { createDemoServices } from "./demo/demo-hardware";
import { createApiClient } from "./http/api-client";
import { createHttpAnprAdapter } from "./anpr.service";
import { createHttpVehicleAdapter } from "./vehicle.service";
import { createHttpServicePackageAdapter } from "./service-package.service";
import { createHttpTransactionAdapter } from "./transaction.service";
import { createHttpPaymentAdapter } from "./payment.service";
import { createHttpWashControllerAdapter } from "./wash-controller.service";

export type { KioskServices } from "./adapters/types";

let instance: KioskServices | null = null;

/** Một bộ dịch vụ cho cả ứng dụng. demo: thiết bị giả lập. live: gọi Kiosk Backend / API Gateway. */
export function getServices(): KioskServices {
  if (instance) return instance;
  if (kioskConfig.mode === "demo") {
    // ?demoSpeed=40 cho chạy thử nhanh hơn (mặc định 12 lần thời gian thật).
    const q = typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("demoSpeed")) : 0;
    instance = createDemoServices({ speed: q > 0 ? q : undefined });
  } else {
    const api = createApiClient(kioskConfig.apiBaseUrl, kioskConfig.kioskId);
    instance = {
      mode: "live",
      anpr: createHttpAnprAdapter(api, kioskConfig.kioskId),
      vehicles: createHttpVehicleAdapter(api),
      servicePackages: createHttpServicePackageAdapter(api),
      transactions: createHttpTransactionAdapter(api),
      payments: createHttpPaymentAdapter(api),
      washController: createHttpWashControllerAdapter(api, kioskConfig.washWsUrl),
    };
  }
  return instance;
}

/** Cho kiểm thử: thay bộ dịch vụ. */
export function setServices(s: KioskServices | null): void {
  instance = s;
}
