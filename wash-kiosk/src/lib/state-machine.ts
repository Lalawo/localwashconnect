import type { KioskStep, TransactionStatus } from "@/types";

/**
 * Bảng chuyển trạng thái hợp lệ của một phiên giao dịch trên kiosk.
 * Luồng chính: IDLE → VEHICLE_DETECTED → VEHICLE_CONFIRMED → SERVICE_SELECTED → PAYMENT_PENDING → PAYMENT_CONFIRMED → WASHING → COMPLETED.
 * Không có đường nào đi tới WASHING mà không qua PAYMENT_CONFIRMED, nên không thể bỏ qua thanh toán.
 */
export const TRANSITIONS: Record<TransactionStatus, readonly TransactionStatus[]> = {
  IDLE: ["VEHICLE_DETECTED", "ANPR_FAILED"],
  // Camera đọc lại (xe khác đến, khách sửa biển số) thì thay kết quả.
  VEHICLE_DETECTED: ["VEHICLE_DETECTED", "VEHICLE_CONFIRMED", "IDLE"],
  // Khách được quay lại sửa biển số hoặc đổi gói trước khi trả tiền.
  VEHICLE_CONFIRMED: ["SERVICE_SELECTED", "VEHICLE_DETECTED", "IDLE"],
  SERVICE_SELECTED: ["SERVICE_SELECTED", "PAYMENT_PENDING", "VEHICLE_CONFIRMED", "VEHICLE_DETECTED", "IDLE"],
  PAYMENT_PENDING: ["PAYMENT_CONFIRMED", "PAYMENT_FAILED", "PAYMENT_TIMEOUT", "SERVICE_SELECTED", "IDLE"],
  PAYMENT_CONFIRMED: ["WASHING", "MACHINE_ERROR", "REFUND_PENDING"],
  WASHING: ["COMPLETED", "MACHINE_ERROR", "WASH_INTERRUPTED"],
  COMPLETED: ["IDLE"],
  // Camera không đọc được: khách nhập tay (VEHICLE_DETECTED nguồn MANUAL) hoặc gọi nhân viên.
  ANPR_FAILED: ["VEHICLE_DETECTED", "IDLE"],
  PAYMENT_FAILED: ["PAYMENT_PENDING", "SERVICE_SELECTED", "IDLE"],
  PAYMENT_TIMEOUT: ["PAYMENT_PENDING", "SERVICE_SELECTED", "IDLE"],
  // Đã thu tiền mà máy lỗi: luôn đi qua REFUND_PENDING (hoàn tiền hoặc rửa lại do nhân viên/hệ thống xử lý).
  MACHINE_ERROR: ["REFUND_PENDING", "WASHING", "IDLE"],
  WASH_INTERRUPTED: ["REFUND_PENDING", "WASHING", "IDLE"],
  REFUND_PENDING: ["IDLE"],
};

export function canTransition(from: TransactionStatus, to: TransactionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class InvalidTransitionError extends Error {
  constructor(public readonly from: TransactionStatus, public readonly to: TransactionStatus) {
    super(`Không được chuyển trạng thái ${from} → ${to}`);
    this.name = "InvalidTransitionError";
  }
}

export function assertTransition(from: TransactionStatus, to: TransactionStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** Màn hình (bước trên thanh tiến trình) ứng với trạng thái giao dịch. */
export function stepOf(status: TransactionStatus): KioskStep {
  switch (status) {
    case "IDLE":
    case "VEHICLE_DETECTED":
      return "ANPR";
    case "VEHICLE_CONFIRMED":
    case "SERVICE_SELECTED":
      return "SERVICE";
    case "PAYMENT_PENDING":
      return "PAYMENT";
    case "PAYMENT_CONFIRMED":
    case "WASHING":
      return "WASHING";
    case "COMPLETED":
      return "COMPLETED";
    default:
      return "ERROR";
  }
}

export const STEPS: readonly Exclude<KioskStep, "ERROR">[] = ["ANPR", "SERVICE", "PAYMENT", "WASHING", "COMPLETED"];

/** Thứ tự 1..5 của bước; lỗi giữ bước gần nhất mà khách đã tới. */
export function stepIndex(step: KioskStep): number {
  const i = STEPS.indexOf(step as (typeof STEPS)[number]);
  return i < 0 ? -1 : i;
}

/** Trạng thái ngoại lệ đã thu tiền của khách (cần hoàn hoặc rửa lại). */
export function moneyAtStake(status: TransactionStatus): boolean {
  return status === "PAYMENT_CONFIRMED" || status === "WASHING" || status === "MACHINE_ERROR" || status === "WASH_INTERRUPTED" || status === "REFUND_PENDING";
}
