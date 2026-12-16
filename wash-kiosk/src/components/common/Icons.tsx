import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 32, p: P) => ({ width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, style: { flexShrink: 0 }, ...p });

export const CarIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><path d="M5 17h14M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6v4a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-1H7v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><path d="M3 13h18" /><circle cx="7.5" cy="15" r=".6" fill="currentColor" /><circle cx="16.5" cy="15" r=".6" fill="currentColor" /></svg>
);
export const MotorcycleIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><circle cx="5" cy="16" r="3" /><circle cx="19" cy="16" r="3" /><path d="M5 16l4-6h5l3 6M9 10l-1-3H6M14 10l1-3h3" /><path d="M12 16h-3" /></svg>
);
export const CheckIcon = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>);
export const QrIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" /></svg>
);
export const CashIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 9v.01M18 15v.01" /></svg>
);
export const PhoneIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>
);
export const CameraIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="12.5" r="3.5" /></svg>
);
export const AlertIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.01" /></svg>
);
export const ClockIcon = ({ size, ...p }: P) => (<svg {...base(size, p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>);
export const KeyboardIcon = ({ size, ...p }: P) => (
  <svg {...base(size, p)}><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></svg>
);
export const DropIcon = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z" /></svg>);
export const UserIcon = ({ size, ...p }: P) => (<svg {...base(size, p)}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>);
export const ArrowLeftIcon = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M15 5l-7 7 7 7" /></svg>);
export const ArrowRightIcon = ({ size, ...p }: P) => (<svg {...base(size, p)}><path d="M9 5l7 7-7 7" /></svg>);
export const StopIcon = ({ size, ...p }: P) => (<svg {...base(size, p)}><rect x="6" y="6" width="12" height="12" rx="2" /></svg>);

export function VehicleIcon({ type, size }: { type: "2W" | "4W" | "UNKNOWN"; size?: number }) {
  return type === "2W" ? <MotorcycleIcon size={size} /> : <CarIcon size={size} />;
}
