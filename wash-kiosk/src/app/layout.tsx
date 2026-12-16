import type { Metadata, Viewport } from "next";
import "@/styles/kiosk.css";

export const metadata: Metadata = {
  title: "AUTO WASH Kiosk",
  description: "Kiosk rửa xe tự phục vụ tích hợp ANPR",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#0B1F3A",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
