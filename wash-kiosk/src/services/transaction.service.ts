import type { TransactionAdapter } from "./adapters/types";
import type { ApiClient } from "./http/api-client";
import type { Transaction } from "@/types";

/**
 * POST /api/transactions                     → Transaction (trạng thái SERVICE_SELECTED trên platform)
 * POST /api/transactions/{id}/complete       → lưu lịch sử rửa theo biển số, đồng bộ ParkOS / Wash Platform
 * POST /api/transactions/{id}/status         → trạng thái ngoại lệ (PAYMENT_TIMEOUT, MACHINE_ERROR, REFUND_PENDING...)
 */
export function createHttpTransactionAdapter(api: ApiClient): TransactionAdapter {
  return {
    create: (input) => api.post<Transaction>("/api/transactions", input, { "Idempotency-Key": input.idempotencyKey }),
    complete: async (id, data) => {
      await api.post("/api/transactions/" + encodeURIComponent(id) + "/complete", data);
    },
    reportStatus: async (id, status, reason) => {
      await api.post("/api/transactions/" + encodeURIComponent(id) + "/status", { status, reason });
    },
  };
}
