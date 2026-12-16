import type { PaymentAdapter } from "./adapters/types";
import { poll, type ApiClient } from "./http/api-client";
import type { PaymentOrder, PaymentUpdate } from "@/types";

/**
 * POST /api/payments                 → PaymentOrder (QR riêng cho giao dịch, hoặc phiên nhận tiền mặt)
 * GET  /api/payments/{id}/status     → PaymentUpdate (do ngân hàng callback / bộ nhận tiền / nhân viên xác nhận ở backend)
 * POST /api/payments/{id}/cancel
 * Không có API nào cho kiosk tự báo "đã thanh toán".
 */
export function createHttpPaymentAdapter(api: ApiClient): PaymentAdapter {
  return {
    create: ({ idempotencyKey, ...body }) => api.post<PaymentOrder>("/api/payments", body, { "Idempotency-Key": idempotencyKey }),
    watch(paymentId, onUpdate) {
      let done = false;
      const stop = poll(async () => {
        if (done) return;
        const u = await api.get<PaymentUpdate>("/api/payments/" + encodeURIComponent(paymentId) + "/status");
        onUpdate(u);
        if (u.status !== "PENDING" && u.status !== "CREATING") {
          done = true;
          stop();
        }
      }, 2000);
      return stop;
    },
    cancel: async (paymentId) => {
      await api.post("/api/payments/" + encodeURIComponent(paymentId) + "/cancel");
    },
  };
}
