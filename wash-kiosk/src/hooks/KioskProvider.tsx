"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { kioskConfig } from "@/config/kiosk.config";
import { getServices, type KioskServices } from "@/services";
import { kioskStore } from "@/store/kiosk.store";
import { createKioskFlow, type KioskFlow } from "@/lib/kiosk-flow";

interface Ctx {
  flow: KioskFlow;
  services: KioskServices;
}

const KioskContext = createContext<Ctx | null>(null);

export function KioskProvider({ children }: { children: ReactNode }) {
  const value = useMemo(() => {
    const services = getServices();
    return { services, flow: createKioskFlow(kioskStore, services, kioskConfig) };
  }, []);
  return <KioskContext.Provider value={value}>{children}</KioskContext.Provider>;
}

export function useKioskContext(): Ctx {
  const c = useContext(KioskContext);
  if (!c) throw new Error("Thiếu <KioskProvider>");
  return c;
}
