export type PaymentMethod = "QR" | "CASH";

/** Trạng thái do Payment Gateway hoặc bộ nhận tiền báo về. Kiosk không tự đặt PAID. */
export type PaymentStatus = "IDLE" | "CREATING" | "PENDING" | "PAID" | "FAILED" | "EXPIRED" | "CANCELLED";

export interface PaymentOrder {
  paymentId: string;
  transactionId: string;
  method: PaymentMethod;
  amount: number;
  currency: "VND";
  /** Chuỗi VietQR/EMVCo để vẽ mã QR (QR). */
  qrContent?: string;
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
  transferContent?: string;
  /** Mã đọc cho nhân viên khi trả tiền mặt cho nhân viên. */
  staffCode?: string;
  expiresAt: string;
  /** Có bộ nhận tiền giấy (CASH). */
  cashAcceptor?: boolean;
}

export interface PaymentUpdate {
  paymentId: string;
  status: PaymentStatus;
  /** Tiền mặt đã nhận (CASH). */
  amountReceived?: number;
  /** Ai/cái gì xác nhận: cổng thanh toán, bộ nhận tiền, nhân viên. */
  confirmedBy?: "GATEWAY" | "CASH_ACCEPTOR" | "STAFF";
  reason?: string;
  at: string;
}
