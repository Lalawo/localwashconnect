"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { theme } from "@/config/theme.config";

/**
 * Khung kiosk 1920 × 1080: Header, thanh 5 bước, nội dung, Footer.
 * Co giãn đều theo màn hình thật để cùng một bản thiết kế chạy được trên mọi kích thước kiosk 16:9.
 */
export function KioskLayout({
  header,
  progress,
  footer,
  children,
  vehicleType,
  onAnyTouch,
}: {
  header: ReactNode;
  progress: ReactNode;
  footer: ReactNode;
  children: ReactNode;
  vehicleType?: string;
  onAnyTouch?: () => void;
}) {
  const [scale, setScale] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / theme.screen.width, window.innerHeight / theme.screen.height));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <div className="kiosk-viewport" onPointerDown={onAnyTouch} onContextMenu={(e) => e.preventDefault()}>
      <div ref={ref} className="kiosk-stage relative flex flex-col bg-surface" style={{ transform: `scale(${scale})` }} data-vehicle={vehicleType}>
        {header}
        {progress}
        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden px-14 py-8">{children}</main>
        {footer}
      </div>
    </div>
  );
}
