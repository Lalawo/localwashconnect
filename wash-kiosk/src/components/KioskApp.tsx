"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useKiosk } from "@/hooks/useKiosk";
import { useKioskStore } from "@/store/kiosk.store";
import { KioskLayout } from "./layout/KioskLayout";
import { KioskHeader } from "./layout/KioskHeader";
import { KioskFooter } from "./layout/KioskFooter";
import { StepProgress } from "./layout/StepProgress";
import { AnprScreen } from "./anpr/AnprScreen";
import { ServiceSelector } from "./service/ServiceSelector";
import { PaymentScreen } from "./payment/PaymentScreen";
import { WashingScreen } from "./washing/WashingScreen";
import { CompletionScreen } from "./completed/CompletionScreen";
import { ErrorScreen } from "./common/ErrorScreen";
import { StaffCallModal } from "./common/StaffCallModal";
import { DemoPanel } from "./demo/DemoPanel";

/** Bộ khung kiosk: chọn màn hình theo currentStep. Không có logic thiết bị ở đây. */
export function KioskApp() {
  const { flow, step, resetIn, anpr, payment, demo } = useKiosk();
  const vehicleType = useKioskStore((s) => s.vehicle?.vehicleType);
  const status = useKioskStore((s) => s.status);
  const errorAt = useKioskStore((s) => s.error?.atStep);
  const touch = useKioskStore((s) => s.touch);
  const [staff, setStaff] = useState(false);

  // ANPR_FAILED vẫn ở màn hình bước 1 (có nút nhập tay), các lỗi khác dùng màn hình lỗi.
  const screenKey = status === "ANPR_FAILED" ? "ANPR" : step;

  return (
    <KioskLayout
      vehicleType={vehicleType && vehicleType !== "UNKNOWN" ? vehicleType : undefined}
      onAnyTouch={touch}
      header={
        <>
          <KioskHeader />
          {demo && <DemoPanel demo={demo} />}
        </>
      }
      progress={<StepProgress currentStep={status === "ANPR_FAILED" ? "ANPR" : step} errorAt={errorAt} />}
      footer={<KioskFooter onCallStaff={() => setStaff(true)} demo={!!demo} />}
    >
      <AnimatePresence mode="wait">
        <motion.div key={screenKey} className="h-full min-h-0" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.25 }}>
          {screenKey === "ANPR" && <AnprScreen flow={flow} autoConfirmIn={anpr.autoConfirmIn} lowConfidence={anpr.lowConfidence} onCallStaff={() => setStaff(true)} />}
          {screenKey === "SERVICE" && <ServiceSelector flow={flow} />}
          {screenKey === "PAYMENT" && <PaymentScreen flow={flow} secondsLeft={payment.secondsLeft} demo={!!demo} />}
          {screenKey === "WASHING" && <WashingScreen flow={flow} />}
          {screenKey === "COMPLETED" && <CompletionScreen resetIn={resetIn} onFinish={() => flow.reset()} />}
          {screenKey === "ERROR" && <ErrorScreen flow={flow} resetIn={resetIn} onCallStaff={() => setStaff(true)} />}
        </motion.div>
      </AnimatePresence>
      {staff && <StaffCallModal onClose={() => setStaff(false)} />}
    </KioskLayout>
  );
}
