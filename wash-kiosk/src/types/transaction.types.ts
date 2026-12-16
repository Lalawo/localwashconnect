import type { VehicleRecognition } from "./vehicle.types";
import type { WashService } from "./service.types";
import type { PaymentMethod } from "./payment.types";

/** Bước khách nhìn thấy trên thanh tiến trình (cộng thêm màn hình lỗi). */
export type KioskStep = "ANPR" | "SERVICE" | "PAYMENT" | "WASHING" | "COMPLETED" | "ERROR";

/** Trạng thái giao dịch (Transaction State Machine). */
export type TransactionStatus =
  | "IDLE"
  | "VEHICLE_DETECTED"
  /** Khách (hoặc cấu hình tự xác nhận) đã xác nhận đúng xe: sang bước chọn dịch vụ. */
  | "VEHICLE_CONFIRMED"
  | "SERVICE_SELECTED"
  | "PAYMENT_PENDING"
  | "PAYMENT_CONFIRMED"
  | "WASHING"
  | "COMPLETED"
  // Ngoại lệ
  | "ANPR_FAILED"
  | "PAYMENT_FAILED"
  | "PAYMENT_TIMEOUT"
  | "MACHINE_ERROR"
  | "WASH_INTERRUPTED"
  | "REFUND_PENDING";

export const EXCEPTION_STATUSES = [
  "ANPR_FAILED",
  "PAYMENT_FAILED",
  "PAYMENT_TIMEOUT",
  "MACHINE_ERROR",
  "WASH_INTERRUPTED",
  "REFUND_PENDING",
] as const;
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];

export interface Transaction {
  transactionId: string;
  kioskId: string;
  washSiteId: string;
  status: TransactionStatus;
  vehicle: VehicleRecognition;
  service: WashService;
  amount: number;
  paymentMethod?: PaymentMethod;
  paymentId?: string;
  washId?: string;
  createdAt: string;
  paidAt?: string;
  completedAt?: string;
}
