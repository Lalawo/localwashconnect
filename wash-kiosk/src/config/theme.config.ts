import type { KnownVehicleType } from "@/types";

/** Design system: màu, cỡ chữ, khoảng cách. Tailwind đọc các biến CSS trong styles/kiosk.css cùng tên. */
export const theme = {
  screen: { width: 1920, height: 1080 },
  color: {
    navy: "#0B1F3A",
    navy2: "#12305A",
    surface: "#F4F7FB",
    white: "#FFFFFF",
    ink: "#0B1F3A",
    muted: "#5B6B82",
    success: "#16A34A",
    warning: "#F59E0B",
    error: "#DC2626",
  },
  /** Giao diện đổi màu nhấn theo loại xe để khách nhận ra ngay đang ở luồng xe máy hay ô tô. */
  accent: {
    "2W": { main: "#0EA5A4", soft: "#CCFBF1", label: "2W" },
    "4W": { main: "#2563EB", soft: "#DBEAFE", label: "4W" },
  } satisfies Record<KnownVehicleType, { main: string; soft: string; label: string }>,
  radius: { card: 20, button: 16 },
  touch: { minTarget: 64 },
  font: "Inter, Roboto, 'Segoe UI', system-ui, sans-serif",
} as const;
