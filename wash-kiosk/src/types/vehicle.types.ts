/** Loại xe. 2W = xe hai bánh (xe máy), 4W = xe bốn bánh (ô tô). UNKNOWN = camera chưa phân loại được. */
export type VehicleType = "2W" | "4W" | "UNKNOWN";
export type KnownVehicleType = Exclude<VehicleType, "UNKNOWN">;

/** Kết quả nhận diện chuẩn hóa, mọi camera/ANPR Engine đều được adapter đổi về dạng này. */
export interface VehicleRecognition {
  /** Biển số đã chuẩn hóa, không dấu cách, ví dụ "51H12345". */
  plateNumber: string;
  /** Biển số để hiển thị, ví dụ "51H-123.45". */
  displayPlate: string;
  vehicleType: VehicleType;
  /** Độ tin cậy 0..1. */
  confidence: number;
  imageUrl?: string;
  cameraId: string;
  detectedAt: string;
  /** Nguồn biển số: camera đọc, khách sửa, hay khách tự nhập. */
  source: "ANPR" | "ANPR_CORRECTED" | "MANUAL";
}

/** Thông tin xe đã có trên Wash Management Platform (tra theo biển số). */
export interface VehicleProfile {
  plateNumber: string;
  vehicleType: KnownVehicleType;
  /** Tên đã che, ví dụ "NGUYEN V. A.". Kiosk không bao giờ nhận tên đầy đủ. */
  customerDisplayName?: string;
  washCount: number;
  lastWashAt?: string;
}
