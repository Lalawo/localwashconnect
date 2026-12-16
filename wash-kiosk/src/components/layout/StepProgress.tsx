"use client";
import { Fragment } from "react";
import type { KioskStep } from "@/types";
import { STEPS, stepIndex } from "@/lib/state-machine";
import { useT } from "@/i18n";
import { CheckIcon } from "../common/Icons";

/**
 * Thanh 5 bước: 01 ANPR · 02 SERVICE · 03 PAYMENT · 04 WASH · 05 DONE.
 * Bước đã qua có dấu ✓, bước hiện tại tô màu nhấn, bước lỗi tô đỏ.
 */
export function StepProgress({ currentStep, errorAt }: { currentStep: KioskStep; errorAt?: KioskStep }) {
  const { t } = useT();
  const active = currentStep === "ERROR" ? stepIndex(errorAt ?? "ANPR") : stepIndex(currentStep);
  const codes = ["ANPR", "SERVICE", "PAYMENT", "WASH", "DONE"];

  return (
    <nav className="flex h-[104px] items-center bg-white px-14 shadow-[0_1px_0_#dde5f0]" aria-label="progress">
      {STEPS.map((step, i) => {
        const done = i < active || (currentStep === "COMPLETED" && i === active);
        const now = i === active && !done;
        const failed = now && currentStep === "ERROR";
        return (
          <Fragment key={step}>
            {i > 0 && <div className={`mx-4 h-[5px] flex-1 rounded-full ${i <= active ? "bg-accent" : "bg-line"}`} />}
            <div className="flex items-center gap-4" aria-current={now ? "step" : undefined}>
              <div
                className={`flex h-[56px] w-[56px] flex-none items-center justify-center rounded-full text-[24px] font-extrabold ${
                  failed ? "bg-error text-white" : done ? "bg-success text-white" : now ? "soft-pulse bg-accent text-white" : "bg-surface text-muted ring-2 ring-line"
                }`}
              >
                {done ? <CheckIcon size={30} strokeWidth={3} /> : String(i + 1).padStart(2, "0")}
              </div>
              <div className="leading-tight">
                <div className={`text-[15px] font-bold tracking-[0.14em] ${now ? (failed ? "text-error" : "text-accent") : "text-muted"}`}>{codes[i]}</div>
                <div className={`text-[22px] font-semibold ${now || done ? "text-ink" : "text-muted"}`}>{t(`step.${step}`)}</div>
              </div>
            </div>
          </Fragment>
        );
      })}
    </nav>
  );
}
