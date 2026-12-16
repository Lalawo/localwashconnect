/**
 * Hợp đồng adapter giữa giao diện kiosk và phần cứng/hệ thống.
 * Mỗi loại camera, cổng thanh toán, bộ nhận tiền hay máy rửa chỉ cần một adapter mới; giao diện không đổi.
 * Trình duyệt không bao giờ nói trực tiếp với thiết bị: bản "live" gọi Kiosk Backend / Kiosk Local Service.
 */
import type {
  KnownVehicleType,
  PaymentMethod,
  PaymentOrder,
  PaymentUpdate,
  Transaction,
  TransactionStatus,
  VehicleProfile,
  VehicleRecognition,
  WashService,
  WashStatus,
} from "@/types";

export type Unsubscribe = () => void;

export interface AnprAdapter {
  /** Bắt đầu nghe camera. onDetect: có kết quả. onFail: camera không đọc được hoặc mất kết nối. */
  watch(handlers: { onDetect: (v: VehicleRecognition) => void; onFail: (reason: "NO_PLATE" | "CAMERA_OFFLINE") => void }): Unsubscribe;
}

export interface VehicleAdapter {
  lookup(plateNumber: string): Promise<VehicleProfile | null>;
}

export interface ServicePackageAdapter {
  list(params: { washSiteId: string; kioskId: string; vehicleType: KnownVehicleType }): Promise<WashService[]>;
}

export interface CreateTransactionInput {
  kioskId: string;
  washSiteId: string;
  vehicle: VehicleRecognition;
  vehicleType: KnownVehicleType;
  serviceId: string;
  /** Giá khách nhìn thấy; máy chủ từ chối nếu giá đã đổi (chống lệch giá). */
  expectedAmount: number;
  /** Chống tạo trùng khi mạng chập chờn: cùng khóa → cùng giao dịch. */
  idempotencyKey: string;
}

export interface TransactionAdapter {
  create(input: CreateTransactionInput): Promise<Transaction>;
  complete(transactionId: string, data: { washId: string; completedAt: string }): Promise<void>;
  /** Báo trạng thái ngoại lệ (PAYMENT_TIMEOUT, MACHINE_ERROR, REFUND_PENDING...) để platform xử lý hoàn tiền. */
  reportStatus(transactionId: string, status: TransactionStatus, reason?: string): Promise<void>;
}

export interface PaymentAdapter {
  create(params: { transactionId: string; method: PaymentMethod; amount: number; idempotencyKey: string }): Promise<PaymentOrder>;
  /** Trạng thái do Payment Gateway/bộ nhận tiền báo. Đây là nguồn duy nhất để chuyển sang PAID. */
  watch(paymentId: string, onUpdate: (u: PaymentUpdate) => void): Unsubscribe;
  cancel(paymentId: string): Promise<void>;
}

export interface WashControllerAdapter {
  /** Gửi lệnh chạy chương trình. Máy chủ chỉ chấp nhận khi giao dịch đã PAYMENT_CONFIRMED. */
  start(params: { transactionId: string; paymentId: string; programId: string; idempotencyKey: string }): Promise<{ washId: string }>;
  /** Trạng thái thật từ MCU (WebSocket, hoặc hỏi định kỳ qua REST). */
  watch(washId: string, onStatus: (s: WashStatus) => void, onDisconnect: () => void): Unsubscribe;
  /** Khách yêu cầu dừng: chỉ là yêu cầu, MCU quyết định dừng an toàn. */
  requestStop(washId: string): Promise<void>;
}

/** Nút giả lập của chế độ Demo. Không có trong bản live. */
export interface DemoControls {
  vehicleArrives(kind: "2W" | "4W" | "LOW_CONFIDENCE" | "NO_PLATE"): void;
  gatewayConfirmsPayment(): void;
  insertCash(amount: number): void;
  staffConfirmsCash(): void;
  machineError(): void;
  speed: number;
}

export interface KioskServices {
  mode: "demo" | "live";
  anpr: AnprAdapter;
  vehicles: VehicleAdapter;
  servicePackages: ServicePackageAdapter;
  transactions: TransactionAdapter;
  payments: PaymentAdapter;
  washController: WashControllerAdapter;
  demo?: DemoControls;
}
