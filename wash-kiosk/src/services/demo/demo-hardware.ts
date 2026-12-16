/**
 * THIẾT BỊ GIẢ LẬP CHO CHẾ ĐỘ DEMO.
 * Mọi sự kiện "thành công" ở đây (tiền về, máy rửa xong) chỉ xảy ra khi người thử bấm nút DEMO hoặc theo kịch bản giả lập,
 * và giao diện luôn hiện nhãn CHẾ ĐỘ DEMO. Không dùng file này cho bản live.
 */
import type { KioskServices, Unsubscribe } from "../adapters/types";
import { filterServices } from "../service-package.service";
import { DEMO_PROFILES, DEMO_PROGRAM_STAGES, DEMO_SERVICES, DEMO_VEHICLES } from "./demo-data";
import type { PaymentOrder, PaymentUpdate, Transaction, VehicleRecognition, WashStage, WashStatus } from "@/types";
import { displayPlate, newId } from "@/lib/format";

type Listener<T> = (v: T) => void;

export function createDemoServices(opts: { speed?: number; autoArrive?: boolean } = {}): KioskServices {
  /** Demo chạy nhanh hơn thời gian thật: 1 phút chương trình ≈ 60/speed giây. */
  const speed = opts.speed ?? 12;
  const now = () => new Date().toISOString();
  const later = (fn: () => void, ms: number) => setTimeout(fn, ms);

  let anprListener: { onDetect: Listener<VehicleRecognition>; onFail: Listener<"NO_PLATE" | "CAMERA_OFFLINE"> } | null = null;
  let arrivalCount = 0;
  const transactions = new Map<string, Transaction>();
  const payments = new Map<string, { order: PaymentOrder; received: number; status: PaymentUpdate["status"]; listener?: Listener<PaymentUpdate> }>();
  let activePaymentId: string | null = null;
  let activeWash: { status: WashStatus; timer?: ReturnType<typeof setInterval>; listener?: Listener<WashStatus>; failed?: boolean } | null = null;

  function emitPayment(id: string, patch: Partial<PaymentUpdate>) {
    const p = payments.get(id);
    if (!p) return;
    if (patch.status) p.status = patch.status;
    p.listener?.({ paymentId: id, status: p.status, amountReceived: p.received, at: now(), ...patch });
  }

  function vehicleArrives(kind: "2W" | "4W" | "LOW_CONFIDENCE" | "NO_PLATE") {
    if (!anprListener) return;
    if (kind === "NO_PLATE") return anprListener.onFail("NO_PLATE");
    const v = DEMO_VEHICLES[kind];
    const vehicleType = kind === "LOW_CONFIDENCE" ? "4W" : kind;
    anprListener.onDetect({
      plateNumber: v.plate,
      displayPlate: displayPlate(v.plate),
      vehicleType,
      confidence: v.confidence,
      // Ảnh minh họa chỉ khớp hai xe mẫu; lần đọc kém không có ảnh để không hiện sai biển số.
      imageUrl: kind === "LOW_CONFIDENCE" ? undefined : vehicleType === "2W" ? "/assets/vehicles/motorcycle-cam.svg" : "/assets/vehicles/car-cam.svg",
      cameraId: "DEMO-CAM-01",
      detectedAt: now(),
      source: "ANPR",
    });
  }

  const services: KioskServices = {
    mode: "demo",
    anpr: {
      watch(handlers): Unsubscribe {
        anprListener = handlers;
        // Kịch bản tự chạy: sau 4 giây "có xe đến", lần lượt ô tô rồi xe máy.
        const t = opts.autoArrive === false ? undefined : later(() => vehicleArrives(arrivalCount++ % 2 === 0 ? "4W" : "2W"), 4000);
        return () => {
          if (t) clearTimeout(t);
          if (anprListener === handlers) anprListener = null;
        };
      },
    },
    vehicles: {
      async lookup(plate) {
        return DEMO_PROFILES[plate] ?? null;
      },
    },
    servicePackages: {
      async list({ vehicleType }) {
        await new Promise((r) => setTimeout(r, 250));
        return filterServices(DEMO_SERVICES, vehicleType);
      },
    },
    transactions: {
      async create(input) {
        const service = DEMO_SERVICES.find((s) => s.id === input.serviceId);
        if (!service) throw new Error("SERVICE_NOT_FOUND");
        if (service.price !== input.expectedAmount) throw new Error("PRICE_MISMATCH");
        const tx: Transaction = {
          transactionId: newId("TX"), kioskId: input.kioskId, washSiteId: input.washSiteId, status: "SERVICE_SELECTED",
          vehicle: input.vehicle, service, amount: service.price, createdAt: now(),
        };
        transactions.set(tx.transactionId, tx);
        return tx;
      },
      async complete(id, data) {
        const tx = transactions.get(id);
        if (tx) Object.assign(tx, { status: "COMPLETED", completedAt: data.completedAt, washId: data.washId });
      },
      async reportStatus(id, status) {
        const tx = transactions.get(id);
        if (tx) tx.status = status;
      },
    },
    payments: {
      async create({ transactionId, method, amount }) {
        const paymentId = newId("PAY");
        const tail = transactionId.slice(-6);
        const order: PaymentOrder = {
          paymentId, transactionId, method, amount, currency: "VND",
          // Chuỗi mẫu, KHÔNG phải mã VietQR thật: quét sẽ không chuyển tiền.
          qrContent: method === "QR" ? `DEMO-ONLY|NOT-A-REAL-PAYMENT|${paymentId}|${amount}` : undefined,
          bankName: method === "QR" ? "Ngân hàng mẫu (DEMO)" : undefined,
          accountNumber: method === "QR" ? "0000 0000 0000" : undefined,
          accountName: method === "QR" ? "AUTO WASH DEMO" : undefined,
          transferContent: method === "QR" ? "AW " + tail : undefined,
          staffCode: method === "CASH" ? tail : undefined,
          cashAcceptor: method === "CASH",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        };
        payments.set(paymentId, { order, received: 0, status: "PENDING" });
        activePaymentId = paymentId;
        return order;
      },
      watch(paymentId, onUpdate) {
        const p = payments.get(paymentId);
        if (p) {
          p.listener = onUpdate;
          later(() => emitPayment(paymentId, {}), 0);
        }
        return () => {
          if (p && p.listener === onUpdate) p.listener = undefined;
        };
      },
      async cancel(paymentId) {
        emitPayment(paymentId, { status: "CANCELLED" });
        if (activePaymentId === paymentId) activePaymentId = null;
      },
    },
    washController: {
      async start({ transactionId, programId }) {
        const tx = transactions.get(transactionId);
        // Giống máy chủ thật: không cho chạy máy khi giao dịch chưa được xác nhận thanh toán.
        if (!tx || !tx.paidAt) throw new Error("PAYMENT_NOT_CONFIRMED");
        const def = DEMO_PROGRAM_STAGES[programId] ?? DEMO_PROGRAM_STAGES["PRG-4W-01"];
        const service = tx.service;
        const total = service.durationMinutes * 60;
        const weightSum = def.reduce((a, s) => a + s[3], 0);
        const stageSeconds = def.map((s) => (s[3] / weightSum) * total);
        const stages: WashStage[] = def.map(([code, vi, en]) => ({ stageCode: code, stageName: vi, stageNameEn: en, status: "PENDING" }));
        const washId = newId("WASH");
        let elapsed = 0;
        const status: WashStatus = {
          washId, transactionId, programId, machineState: "STARTING", progress: 0, remainingSeconds: total, stages,
          bayId: "BAY-01", controllerOnline: true, at: now(),
        };
        activeWash = { status };
        const tickMs = 250;
        activeWash.timer = setInterval(() => {
          if (!activeWash || activeWash.failed) return;
          elapsed += (tickMs / 1000) * speed;
          let acc = 0;
          let current = -1;
          stageSeconds.forEach((sec, i) => {
            const st = stages[i];
            if (elapsed >= acc + sec) {
              if (st.status !== "COMPLETED") Object.assign(st, { status: "COMPLETED", completedAt: now(), startedAt: st.startedAt ?? now() });
            } else if (elapsed >= acc && current < 0) {
              current = i;
              if (st.status !== "RUNNING") Object.assign(st, { status: "RUNNING", startedAt: now() });
            }
            acc += sec;
          });
          const done = elapsed >= total;
          const doneCount = stages.filter((s) => s.status === "COMPLETED").length;
          const runningPart = current >= 0 ? Math.min(1, (elapsed - stageSeconds.slice(0, current).reduce((a, b) => a + b, 0)) / stageSeconds[current]) : 0;
          Object.assign(status, {
            machineState: done ? "COMPLETED" : "RUNNING",
            progress: done ? 100 : Math.floor(((doneCount + runningPart) / stages.length) * 100),
            remainingSeconds: Math.max(0, Math.ceil(total - elapsed)),
            at: now(),
          });
          activeWash.listener?.({ ...status, stages: stages.map((s) => ({ ...s })) });
          if (done && activeWash.timer) clearInterval(activeWash.timer);
        }, tickMs);
        return { washId };
      },
      watch(washId, onStatus) {
        if (activeWash && activeWash.status.washId === washId) {
          activeWash.listener = onStatus;
          onStatus({ ...activeWash.status, stages: activeWash.status.stages.map((s) => ({ ...s })) });
        }
        return () => {
          if (activeWash && activeWash.listener === onStatus) activeWash.listener = undefined;
        };
      },
      async requestStop() {
        services.demo?.machineError();
      },
    },
    demo: {
      speed,
      vehicleArrives,
      gatewayConfirmsPayment() {
        if (!activePaymentId) return;
        const p = payments.get(activePaymentId);
        if (!p || p.status !== "PENDING") return;
        p.received = p.order.amount;
        const tx = transactions.get(p.order.transactionId);
        if (tx) tx.paidAt = now();
        emitPayment(activePaymentId, { status: "PAID", confirmedBy: p.order.method === "QR" ? "GATEWAY" : "STAFF" });
      },
      insertCash(amount) {
        if (!activePaymentId) return;
        const p = payments.get(activePaymentId);
        if (!p || p.status !== "PENDING" || p.order.method !== "CASH") return;
        p.received += amount;
        // Bộ nhận tiền đếm đủ thì backend mới xác nhận PAID (kiosk không tự quyết).
        if (p.received >= p.order.amount) {
          const tx = transactions.get(p.order.transactionId);
          if (tx) tx.paidAt = now();
          emitPayment(activePaymentId, { status: "PAID", confirmedBy: "CASH_ACCEPTOR" });
        } else emitPayment(activePaymentId, {});
      },
      staffConfirmsCash() {
        if (!activePaymentId) return;
        const p = payments.get(activePaymentId);
        if (!p || p.status !== "PENDING" || p.order.method !== "CASH") return;
        p.received = p.order.amount;
        const tx = transactions.get(p.order.transactionId);
        if (tx) tx.paidAt = now();
        emitPayment(activePaymentId, { status: "PAID", confirmedBy: "STAFF" });
      },
      machineError() {
        if (!activeWash) return;
        activeWash.failed = true;
        if (activeWash.timer) clearInterval(activeWash.timer);
        const s = activeWash.status;
        s.stages.forEach((st) => {
          if (st.status === "RUNNING") st.status = "FAILED";
        });
        Object.assign(s, { machineState: "FAILED", errorCode: "E-PUMP-02", errorMessage: "Áp lực bơm thấp", at: now() });
        activeWash.listener?.({ ...s, stages: s.stages.map((x) => ({ ...x })) });
      },
    },
  };
  return services;
}
