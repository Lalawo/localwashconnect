import type { WashControllerAdapter } from "./adapters/types";
import { poll, type ApiClient } from "./http/api-client";
import type { WashStatus } from "@/types";

/**
 * POST /api/wash/start          { transactionId, paymentId, programId } → { washId }
 * GET  /api/wash/{id}/status    → WashStatus (hoặc WebSocket: mỗi tin nhắn là một WashStatus)
 * POST /api/wash/{id}/stop      yêu cầu dừng an toàn
 * Kiosk không điều khiển máy: Kiosk Local Service chuyển lệnh cho MCU, MCU báo lại trạng thái thật.
 */
export function createHttpWashControllerAdapter(api: ApiClient, wsUrl?: string): WashControllerAdapter {
  return {
    start: ({ idempotencyKey, ...body }) => api.post<{ washId: string }>("/api/wash/start", body, { "Idempotency-Key": idempotencyKey }),
    watch(washId, onStatus, onDisconnect) {
      if (wsUrl && typeof WebSocket !== "undefined") {
        const ws = new WebSocket(wsUrl.replace(/\/$/, "") + "/wash/" + encodeURIComponent(washId));
        let closedByUs = false;
        ws.onmessage = (e) => {
          try {
            onStatus(JSON.parse(String(e.data)) as WashStatus);
          } catch {
            /* bỏ qua tin hỏng */
          }
        };
        ws.onclose = () => {
          if (!closedByUs) onDisconnect();
        };
        return () => {
          closedByUs = true;
          ws.close();
        };
      }
      let failures = 0;
      return poll(async () => {
        try {
          onStatus(await api.get<WashStatus>("/api/wash/" + encodeURIComponent(washId) + "/status"));
          failures = 0;
        } catch (e) {
          if (++failures === 5) onDisconnect();
          throw e;
        }
      }, 1000);
    },
    requestStop: async (washId) => {
      await api.post("/api/wash/" + encodeURIComponent(washId) + "/stop");
    },
  };
}
