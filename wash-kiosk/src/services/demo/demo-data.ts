import type { VehicleProfile, WashService } from "@/types";

/**
 * DỮ LIỆU MẪU CỦA CHẾ ĐỘ DEMO. Giá minh họa; ở bản live, gói và giá do từng trạm cấu hình trên Wash Management Platform.
 */
export const DEMO_SERVICES: WashService[] = [
  {
    id: "SVC-2W-BASIC", serviceCode: "2W_BASIC", serviceName: "Rửa cơ bản", serviceNameEn: "Basic Wash",
    description: "Xịt nước, bọt tuyết, xả sạch và thổi khô yên xe.", descriptionEn: "Rinse, snow foam, clean rinse and seat air-dry.",
    vehicleTypes: ["2W"], price: 30000, currency: "VND", durationMinutes: 6, washProgramId: "PRG-2W-01",
    stagePreview: ["Làm ướt", "Bọt tuyết", "Xả nước", "Thổi khô"], isActive: true, sortOrder: 1,
  },
  {
    id: "SVC-2W-PREMIUM", serviceCode: "2W_PREMIUM", serviceName: "Rửa nâng cao", serviceNameEn: "Premium Wash",
    description: "Thêm rửa gầm, vệ sinh mâm và phủ bóng nhanh.", descriptionEn: "Adds underbody, rim cleaning and quick shine.",
    vehicleTypes: ["2W"], price: 50000, currency: "VND", durationMinutes: 9, washProgramId: "PRG-2W-02",
    stagePreview: ["Làm ướt", "Bọt tuyết", "Rửa gầm và mâm", "Xả nước", "Phủ bóng", "Thổi khô"], recommended: true, isActive: true, sortOrder: 2,
  },
  {
    id: "SVC-4W-BASIC", serviceCode: "4W_BASIC", serviceName: "Rửa ngoại thất", serviceNameEn: "Basic Wash",
    description: "Rửa sơ bộ, bọt tuyết, xịt áp lực cao, xả và sấy.", descriptionEn: "Pre-wash, foam, high-pressure, rinse and dry.",
    vehicleTypes: ["4W"], price: 80000, currency: "VND", durationMinutes: 8, washProgramId: "PRG-4W-01",
    stagePreview: ["Rửa sơ bộ", "Phun bọt", "Xịt áp lực cao", "Xả nước", "Sấy khô"], isActive: true, sortOrder: 1,
  },
  {
    id: "SVC-4W-PREMIUM", serviceCode: "4W_PREMIUM", serviceName: "Rửa cao cấp", serviceNameEn: "Premium Wash",
    description: "Thêm rửa gầm, bọt hai màu và sáp phủ bóng.", descriptionEn: "Adds underbody, tri-color foam and wax.",
    vehicleTypes: ["4W"], price: 120000, currency: "VND", durationMinutes: 12, washProgramId: "PRG-4W-02",
    stagePreview: ["Rửa sơ bộ", "Phun bọt", "Xịt áp lực cao", "Xả nước", "Sấy khô"], recommended: true, isActive: true, sortOrder: 2,
  },
  {
    id: "SVC-4W-CERAMIC", serviceCode: "4W_CERAMIC", serviceName: "Rửa phủ Ceramic", serviceNameEn: "Ceramic Shield",
    description: "Gói cao cấp kèm lớp phủ Ceramic bảo vệ sơn 30 ngày.", descriptionEn: "Premium wash plus 30-day ceramic paint protection.",
    vehicleTypes: ["4W"], price: 180000, currency: "VND", durationMinutes: 15, washProgramId: "PRG-4W-03",
    stagePreview: ["Rửa sơ bộ", "Phun bọt", "Xịt áp lực cao", "Phủ Ceramic", "Xả nước", "Sấy khô"], isActive: true, sortOrder: 3,
  },
];

/** Công đoạn MCU giả lập báo về cho từng chương trình (mã, tên VI, tên EN, tỷ lệ thời gian). */
export const DEMO_PROGRAM_STAGES: Record<string, [string, string, string, number][]> = {
  "PRG-2W-01": [["WET", "Làm ướt", "Pre-wet", 1], ["FOAM", "Bọt tuyết", "Snow foam", 1.5], ["RINSE", "Xả nước", "Rinse", 1.5], ["AIR", "Thổi khô", "Air dry", 2]],
  "PRG-2W-02": [["WET", "Làm ướt", "Pre-wet", 1], ["FOAM", "Bọt tuyết", "Snow foam", 1.5], ["UNDER", "Rửa gầm và mâm", "Underbody & rims", 2], ["RINSE", "Xả nước", "Rinse", 1.5], ["SHINE", "Phủ bóng", "Quick shine", 1], ["AIR", "Thổi khô", "Air dry", 2]],
  "PRG-4W-01": [["PRE", "Rửa sơ bộ", "Pre-wash", 1], ["FOAM", "Phun bọt", "Foam application", 1.5], ["HP", "Xịt áp lực cao", "High-pressure wash", 2], ["RINSE", "Xả nước", "Rinse", 1.5], ["DRY", "Sấy khô", "Drying", 2]],
  "PRG-4W-02": [["PRE", "Rửa sơ bộ", "Pre-wash", 1], ["FOAM", "Phun bọt", "Foam application", 1.5], ["HP", "Xịt áp lực cao", "High-pressure wash", 2], ["RINSE", "Xả nước", "Rinse", 1.5], ["DRY", "Sấy khô", "Drying", 2]],
  "PRG-4W-03": [["PRE", "Rửa sơ bộ", "Pre-wash", 1], ["FOAM", "Phun bọt", "Foam application", 1.5], ["HP", "Xịt áp lực cao", "High-pressure wash", 2], ["CER", "Phủ Ceramic", "Ceramic coating", 2], ["RINSE", "Xả nước", "Rinse", 1.5], ["DRY", "Sấy khô", "Drying", 2]],
};

/** Xe mẫu camera giả lập "nhìn thấy". */
export const DEMO_VEHICLES = {
  "4W": { plate: "51H12345", confidence: 0.97 },
  "2W": { plate: "59X112345", confidence: 0.94 },
  LOW_CONFIDENCE: { plate: "51K67890", confidence: 0.68 },
} as const;

export const DEMO_PROFILES: Record<string, VehicleProfile> = {
  "51H12345": { plateNumber: "51H12345", vehicleType: "4W", customerDisplayName: "NGUYEN V. A.", washCount: 7, lastWashAt: "2026-12-01T09:12:00+07:00" },
  "59X112345": { plateNumber: "59X112345", vehicleType: "2W", washCount: 2 },
};
