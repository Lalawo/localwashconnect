import type { KnownVehicleType } from "./vehicle.types";

/** Gói rửa. Lấy từ cấu hình Wash Management Platform, không viết cứng trong kiosk. */
export interface WashService {
  id: string;
  serviceCode: string;
  serviceName: string;
  serviceNameEn?: string;
  description: string;
  descriptionEn?: string;
  vehicleTypes: KnownVehicleType[];
  price: number;
  currency: "VND";
  durationMinutes: number;
  /** Chương trình rửa gửi xuống Wash Controller/MCU. */
  washProgramId: string;
  /** Tên các công đoạn để khách xem trước; trạng thái thật lấy từ MCU lúc rửa. */
  stagePreview: string[];
  imageUrl?: string;
  recommended?: boolean;
  isActive: boolean;
  sortOrder: number;
}
