/**
 * Điều phối nghiệp vụ của một phiên kiosk: nối store (trạng thái) với các adapter (ANPR, thanh toán, máy rửa, platform).
 * Không phụ thuộc React, nên chạy được trong kiểm thử. Các hook trong src/hooks chỉ gọi vào đây theo vòng đời màn hình.
 */
import type { KioskConfig } from "@/config/kiosk.config";
import type { KioskServices, Unsubscribe } from "@/services/adapters/types";
import type { KioskStore } from "@/store/kiosk.store";
import type { KnownVehicleType, PaymentMethod, VehicleRecognition, WashService } from "@/types";
import { displayPlate, newId, normalizePlate } from "./format";

export type KioskFlow = ReturnType<typeof createKioskFlow>;

export function createKioskFlow(store: KioskStore, services: KioskServices, config: KioskConfig) {
  const s = () => store.getState();
  let paymentSub: Unsubscribe | null = null;
  let washSub: Unsubscribe | null = null;
  /** Giao dịch đã gửi lệnh chạy máy: chống gửi lệnh hai lần (double wash). */
  const washRequested = new Set<string>();
  /** Phiên đã báo hoàn tất lên platform. */
  const completedReported = new Set<string>();

  /** Kết quả async về muộn sau khi kiosk đã reset thì bỏ. */
  const sameSession = (id: number) => s().sessionId === id;

  function stopPayment() {
    paymentSub?.();
    paymentSub = null;
  }
  function stopWash() {
    washSub?.();
    washSub = null;
  }

  async function loadServices(vehicleType: KnownVehicleType) {
    const sid = s().sessionId;
    s().setServices([], true);
    try {
      const list = await services.servicePackages.list({ washSiteId: config.washSiteId, kioskId: config.kioskId, vehicleType });
      if (sameSession(sid)) s().setServices(list, false);
    } catch {
      if (sameSession(sid)) s().setServices([], false);
    }
  }

  return {
    /** Nghe camera khi kiosk đang chờ xe. */
    watchAnpr(): Unsubscribe {
      return services.anpr.watch({
        onDetect: async (v) => {
          const sid = s().sessionId;
          let profile = null;
          try {
            profile = await services.vehicles.lookup(v.plateNumber);
          } catch {
            /* không tra được thì vẫn dùng kết quả camera */
          }
          if (sameSession(sid)) s().vehicleDetected(v, profile);
        },
        onFail: (reason) => s().anprFailed(reason),
      });
    },

    /** Khách nhập/sửa biển số và (nếu cần) chọn loại xe. */
    async enterPlateManually(raw: string, vehicleType: KnownVehicleType) {
      const plate = normalizePlate(raw);
      const prev = s().vehicle;
      const v: VehicleRecognition = {
        plateNumber: plate,
        displayPlate: displayPlate(plate),
        vehicleType,
        confidence: 1,
        imageUrl: prev?.imageUrl,
        cameraId: prev?.cameraId ?? "MANUAL",
        detectedAt: new Date().toISOString(),
        source: prev && prev.source !== "MANUAL" ? "ANPR_CORRECTED" : "MANUAL",
      };
      const sid = s().sessionId;
      let profile = null;
      try {
        profile = await services.vehicles.lookup(plate);
      } catch {
        /* bỏ qua */
      }
      if (!sameSession(sid)) return;
      // Nhập tay luôn đặt lại kết quả, kể cả khi đang ở VEHICLE_DETECTED.
      const st = s().status;
      if (st === "VEHICLE_CONFIRMED" || st === "SERVICE_SELECTED") s().backToVehicle();
      s().vehicleDetected(v, profile);
    },

    async confirmVehicle() {
      const v = s().vehicle;
      if (!v || v.vehicleType === "UNKNOWN") return;
      s().confirmVehicle();
      await loadServices(v.vehicleType);
    },

    selectService(svc: WashService) {
      s().selectService(svc);
    },

    /** Tạo giao dịch trên platform rồi sang bước thanh toán (mặc định QR). */
    async proceedToPayment() {
      const st = s();
      const v = st.vehicle;
      const svc = st.selectedService;
      if (st.status !== "SERVICE_SELECTED" || !v || !svc || v.vehicleType === "UNKNOWN") return;
      const sid = st.sessionId;
      const tx = await services.transactions.create({
        kioskId: config.kioskId,
        washSiteId: config.washSiteId,
        vehicle: v,
        vehicleType: v.vehicleType,
        serviceId: svc.id,
        expectedAmount: svc.price,
        idempotencyKey: `${config.kioskId}-${sid}-${svc.id}`,
      });
      if (!sameSession(sid)) return;
      s().paymentStarted(tx);
      await this.createPaymentOrder();
    },

    /** Đổi phương thức: hủy lệnh cũ (nếu chưa có tiền vào), tạo lệnh mới. */
    async choosePaymentMethod(m: PaymentMethod) {
      const st = s();
      if (st.status !== "PAYMENT_PENDING" || st.paymentMethod === m || st.amountReceived > 0) return;
      const old = st.paymentOrder;
      stopPayment();
      s().setPaymentMethod(m);
      if (old) void services.payments.cancel(old.paymentId).catch(() => undefined);
      await this.createPaymentOrder();
    },

    async createPaymentOrder() {
      const st = s();
      const tx = st.transaction;
      const method = st.paymentMethod;
      if (st.status !== "PAYMENT_PENDING" || !tx || !method) return;
      const sid = st.sessionId;
      try {
        const order = await services.payments.create({
          transactionId: tx.transactionId,
          method,
          amount: tx.amount,
          idempotencyKey: `${tx.transactionId}-${method}`,
        });
        if (!sameSession(sid) || s().paymentMethod !== method || s().status !== "PAYMENT_PENDING") {
          void services.payments.cancel(order.paymentId).catch(() => undefined);
          return;
        }
        s().setPaymentOrder(order);
        stopPayment();
        paymentSub = services.payments.watch(order.paymentId, (u) => s().paymentUpdated(u));
      } catch (e) {
        if (sameSession(sid) && s().status === "PAYMENT_PENDING") s().fail("PAYMENT_FAILED", { message: (e as Error).message });
      }
    },

    /** Hết thời gian chờ tiền: hủy lệnh, báo platform. */
    async paymentTimedOut() {
      const st = s();
      if (st.status !== "PAYMENT_PENDING") return;
      stopPayment();
      if (st.paymentOrder) void services.payments.cancel(st.paymentOrder.paymentId).catch(() => undefined);
      s().fail("PAYMENT_TIMEOUT");
      if (st.transaction) void services.transactions.reportStatus(st.transaction.transactionId, "PAYMENT_TIMEOUT").catch(() => undefined);
    },

    /** Khách bấm Quay lại ở màn thanh toán. */
    async cancelPayment() {
      const st = s();
      if (st.status !== "PAYMENT_PENDING" || st.amountReceived > 0) return;
      stopPayment();
      if (st.paymentOrder) void services.payments.cancel(st.paymentOrder.paymentId).catch(() => undefined);
      s().backToService();
    },

    /** Đã xác nhận thanh toán → gửi lệnh chạy chương trình (một lần duy nhất cho mỗi giao dịch). */
    async startWash() {
      const st = s();
      const tx = st.transaction;
      if (st.status !== "PAYMENT_CONFIRMED" || st.paymentStatus !== "PAID" || !tx || !tx.paymentId || !st.selectedService) return;
      if (washRequested.has(tx.transactionId)) return;
      washRequested.add(tx.transactionId);
      stopPayment();
      const sid = st.sessionId;
      try {
        const { washId } = await services.washController.start({
          transactionId: tx.transactionId,
          paymentId: tx.paymentId,
          programId: st.selectedService.washProgramId,
          idempotencyKey: `${tx.transactionId}-wash`,
        });
        if (!sameSession(sid)) return;
        s().washStarted(washId);
        stopWash();
        washSub = services.washController.watch(
          washId,
          (w) => {
            s().washUpdated(w);
            if (w.machineState === "COMPLETED") void this.finish();
            else if (w.machineState === "FAILED" || w.machineState === "INTERRUPTED") void this.machineFailed(w.machineState === "FAILED" ? "MACHINE_ERROR" : "WASH_INTERRUPTED", w.errorCode, w.errorMessage);
          },
          () => void this.machineFailed("WASH_INTERRUPTED", "CONTROLLER_OFFLINE"),
        );
      } catch (e) {
        if (sameSession(sid)) await this.machineFailed("MACHINE_ERROR", "START_REJECTED", (e as Error).message);
      }
    },

    /** Máy lỗi khi khách đã trả tiền: báo lỗi rồi chuyển sang chờ hoàn tiền / rửa lại. */
    async machineFailed(kind: "MACHINE_ERROR" | "WASH_INTERRUPTED", code?: string, message?: string) {
      const st = s();
      if (st.status !== "WASHING" && st.status !== "PAYMENT_CONFIRMED") return;
      stopWash();
      s().fail(kind, { code, message });
      const tx = st.transaction;
      if (tx) {
        await services.transactions.reportStatus(tx.transactionId, kind, code).catch(() => undefined);
        await services.transactions.reportStatus(tx.transactionId, "REFUND_PENDING", code).catch(() => undefined);
      }
      if (s().status === kind) s().fail("REFUND_PENDING", { code, message });
    },

    /** MCU báo xong → lưu giao dịch, cập nhật lịch sử, đồng bộ platform. */
    async finish() {
      const st = s();
      const tx = st.transaction;
      if (st.status !== "WASHING" || !tx || !st.washId || st.wash?.machineState !== "COMPLETED") return;
      stopWash();
      s().washCompleted();
      if (completedReported.has(tx.transactionId)) return;
      completedReported.add(tx.transactionId);
      await services.transactions.complete(tx.transactionId, { washId: st.washId, completedAt: new Date().toISOString() }).catch(() => undefined);
    },

    async requestStop() {
      const id = s().washId;
      if (id && s().status === "WASHING") await services.washController.requestStop(id).catch(() => undefined);
    },

    /** Về màn hình chờ xe tiếp theo. */
    reset() {
      const st = s();
      if (st.status === "PAYMENT_PENDING" && st.paymentOrder && st.amountReceived === 0) {
        void services.payments.cancel(st.paymentOrder.paymentId).catch(() => undefined);
      }
      // Đang rửa thì không reset (máy vẫn chạy, khách đã trả tiền).
      if (st.status === "WASHING" || st.status === "PAYMENT_CONFIRMED") return;
      stopPayment();
      stopWash();
      s().reset();
    },
  };
}
