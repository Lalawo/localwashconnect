import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Kiosk chạy toàn màn hình, không cần ảnh tối ưu từ máy chủ (ảnh camera đến từ Kiosk Local Service).
  images: { unoptimized: true },
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
