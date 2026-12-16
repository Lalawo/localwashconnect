import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import type {
  ExceptionStatus,
  KioskStep,
  PaymentMethod,
  PaymentOrder,
  PaymentStatus,
  PaymentUpdate,
  Transaction,
  TransactionStatus,
  VehicleProfile,
  VehicleRecognition,
  WashService,
  WashStatus,
} from "@/types";
import { assertTransition, stepOf } from "@/lib/state-machine";

export type Language = "vi" | "en";
export type WashUiStatus = "IDLE" | "RUNNING" | "COMPLETED" | "FAILED";

export interface KioskError {
  status: ExceptionStatus;
  /** Mã lỗi kỹ thuật (để nhân viên tra), ví dụ E-PUMP-02. */
  code?: string;
  message?: string;
  /** Bước khách đang ở khi lỗi xảy ra, để thanh tiến trình vẫn đánh dấu đúng. */
  atStep: Exclude<KioskStep, "ERROR">;
  /** Lỗi gốc khi chuyển tiếp sang REFUND_PENDING (MACHINE_ERROR hoặc WASH_INTERRUPTED). */
  cause?: ExceptionStatus;
}

export interface KioskState {
  /** Trạng thái giao dịch: nguồn sự thật duy nhất để quyết định màn hình. */
  status: TransactionStatus;
  currentStep: KioskStep;
  language: Language;

  vehicle: VehicleRecognition | null;
  profile: VehicleProfile | null;
  services: WashService[];
  servicesLoading: boolean;
  selectedService: WashService | null;
  transaction: Transaction | null;

  paymentMethod: PaymentMethod | null;
  paymentOrder: PaymentOrder | null;
  paymentStatus: PaymentStatus;
  amountReceived: number;

  washId: string | null;
  washStatus: WashUiStatus;
  wash: WashStatus | null;

  error: KioskError | null;
  /** Lần khách chạm màn hình gần nhất (ms), cho bộ đếm bỏ dở giao dịch. */
  lastInteractionAt: number;
  /** Đổi mỗi lần reset, để các hook bỏ kết quả trả về muộn của phiên trước. */
  sessionId: number;

  setLanguage: (l: Language) => void;
  touch: () => void;
  vehicleDetected: (v: VehicleRecognition, profile: VehicleProfile | null) => void;
  anprFailed: (reason: string) => void;
  confirmVehicle: () => void;
  backToVehicle: () => void;
  setServices: (list: WashService[], loading: boolean) => void;
  selectService: (s: WashService) => void;
  paymentStarted: (tx: Transaction) => void;
  setPaymentMethod: (m: PaymentMethod) => void;
  setPaymentOrder: (o: PaymentOrder | null) => void;
  paymentUpdated: (u: PaymentUpdate) => void;
  backToService: () => void;
  washStarted: (washId: string) => void;
  washUpdated: (s: WashStatus) => void;
  washCompleted: () => void;
  fail: (status: ExceptionStatus, info?: { code?: string; message?: string }) => void;
  reset: () => void;
}

type Data = Omit<KioskState, { [K in keyof KioskState]: KioskState[K] extends (...a: never[]) => unknown ? K : never }[keyof KioskState]>;

const initialData = (language: Language, sessionId: number): Data => ({
  status: "IDLE",
  currentStep: "ANPR",
  language,
  vehicle: null,
  profile: null,
  services: [],
  servicesLoading: false,
  selectedService: null,
  transaction: null,
  paymentMethod: null,
  paymentOrder: null,
  paymentStatus: "IDLE",
  amountReceived: 0,
  washId: null,
  washStatus: "IDLE",
  wash: null,
  error: null,
  lastInteractionAt: Date.now(),
  sessionId,
});

export function createKioskStore(language: Language = "vi") {
  return createStore<KioskState>()((set, get) => {
    /** Mọi đổi trạng thái giao dịch đều đi qua đây: sai luồng thì ném lỗi, không âm thầm nhảy bước. */
    const go = (to: TransactionStatus, patch: Partial<Data> = {}) => {
      assertTransition(get().status, to);
      set({ ...patch, status: to, currentStep: stepOf(to) });
    };

    return {
      ...initialData(language, 1),

      setLanguage: (l) => set({ language: l, lastInteractionAt: Date.now() }),
      touch: () => set({ lastInteractionAt: Date.now() }),

      vehicleDetected: (v, profile) => {
        // Đã có xe đang chọn dịch vụ thì bỏ qua lần đọc mới (xe phía sau), trừ khi khách quay lại bước 1.
        const s = get().status;
        if (s !== "IDLE" && s !== "VEHICLE_DETECTED" && s !== "ANPR_FAILED") return;
        const vehicleType = v.vehicleType === "UNKNOWN" && profile ? profile.vehicleType : v.vehicleType;
        go("VEHICLE_DETECTED", { vehicle: { ...v, vehicleType }, profile, error: null, lastInteractionAt: Date.now() });
      },
      anprFailed: (reason) => {
        if (get().status !== "IDLE") return;
        go("ANPR_FAILED", { error: { status: "ANPR_FAILED", code: reason, atStep: "ANPR" } });
      },
      confirmVehicle: () => {
        const v = get().vehicle;
        if (!v || v.vehicleType === "UNKNOWN") throw new Error("Chưa xác định loại xe");
        go("VEHICLE_CONFIRMED", { services: [], servicesLoading: true, selectedService: null, lastInteractionAt: Date.now() });
      },
      backToVehicle: () => go("VEHICLE_DETECTED", { selectedService: null, lastInteractionAt: Date.now() }),
      setServices: (list, loading) => set({ services: list, servicesLoading: loading }),
      selectService: (s) => {
        const v = get().vehicle;
        if (!v || v.vehicleType === "UNKNOWN" || !s.vehicleTypes.includes(v.vehicleType) || !s.isActive) throw new Error("Gói không hợp lệ cho loại xe này");
        go("SERVICE_SELECTED", { selectedService: s, lastInteractionAt: Date.now() });
      },
      paymentStarted: (tx) => {
        if (!get().selectedService) throw new Error("Chưa chọn dịch vụ");
        go("PAYMENT_PENDING", { transaction: tx, paymentMethod: "QR", paymentOrder: null, paymentStatus: "CREATING", amountReceived: 0, lastInteractionAt: Date.now() });
      },
      setPaymentMethod: (m) => {
        if (get().status !== "PAYMENT_PENDING" || get().amountReceived > 0) return;
        set({ paymentMethod: m, paymentOrder: null, paymentStatus: "CREATING", lastInteractionAt: Date.now() });
      },
      setPaymentOrder: (o) => set({ paymentOrder: o, paymentStatus: o ? "PENDING" : get().paymentStatus }),
      paymentUpdated: (u) => {
        const st = get();
        // Chỉ nhận cập nhật của đúng lệnh thanh toán đang hiện.
        if (!st.paymentOrder || u.paymentId !== st.paymentOrder.paymentId || st.status !== "PAYMENT_PENDING") return;
        const received = u.amountReceived ?? st.amountReceived;
        if (u.status === "PAID") {
          go("PAYMENT_CONFIRMED", {
            paymentStatus: "PAID",
            amountReceived: received,
            transaction: st.transaction ? { ...st.transaction, status: "PAYMENT_CONFIRMED", paymentMethod: st.paymentOrder.method, paymentId: u.paymentId, paidAt: u.at } : null,
          });
        } else if (u.status === "EXPIRED") {
          go("PAYMENT_TIMEOUT", { paymentStatus: "EXPIRED", amountReceived: received, error: { status: "PAYMENT_TIMEOUT", atStep: "PAYMENT" } });
        } else if (u.status === "FAILED") {
          go("PAYMENT_FAILED", { paymentStatus: "FAILED", amountReceived: received, error: { status: "PAYMENT_FAILED", message: u.reason, atStep: "PAYMENT" } });
        } else {
          set({ paymentStatus: u.status, amountReceived: received });
        }
      },
      backToService: () => {
        if (get().amountReceived > 0) return; // đã có tiền mặt trong máy: không cho quay lại
        go("SERVICE_SELECTED", { transaction: null, paymentOrder: null, paymentStatus: "IDLE", paymentMethod: null, lastInteractionAt: Date.now() });
      },
      washStarted: (washId) => go("WASHING", { washId, washStatus: "RUNNING" }),
      washUpdated: (w) => {
        if (get().washId !== w.washId) return;
        set({ wash: w, washStatus: w.machineState === "FAILED" || w.machineState === "INTERRUPTED" ? "FAILED" : w.machineState === "COMPLETED" ? "COMPLETED" : "RUNNING" });
      },
      washCompleted: () => {
        const st = get();
        // Chỉ MCU báo COMPLETED mới được hoàn tất.
        if (st.wash?.machineState !== "COMPLETED") throw new Error("Máy chưa báo hoàn tất");
        go("COMPLETED", { washStatus: "COMPLETED", transaction: st.transaction ? { ...st.transaction, status: "COMPLETED", completedAt: new Date().toISOString(), washId: st.washId ?? undefined } : null });
      },
      fail: (status, info) => {
        const st = get();
        const atStep = (st.currentStep === "ERROR" ? st.error?.atStep : st.currentStep) ?? "ANPR";
        const cause = st.error && st.error.status !== status ? st.error.status : st.error?.cause;
        go(status, { error: { status, code: info?.code, message: info?.message, atStep, cause } });
      },
      reset: () => {
        const st = get();
        set({ ...initialData(st.language, st.sessionId + 1) });
      },
    };
  });
}

export type KioskStore = ReturnType<typeof createKioskStore>;

/** Store dùng chung cho ứng dụng. */
export const kioskStore = createKioskStore();

export function useKioskStore<T>(selector: (s: KioskState) => T): T {
  return useStore(kioskStore, selector);
}
