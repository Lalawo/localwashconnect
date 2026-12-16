"use client";
import { useT } from "@/i18n";
import type { WashStage } from "@/types";
import { AlertIcon, CheckIcon } from "../common/Icons";

/** Danh sách công đoạn với trạng thái MCU báo: Hoàn thành / Đang thực hiện / Chờ / Lỗi. */
export function WashStages({ stages }: { stages: WashStage[] }) {
  const { t, pick } = useT();
  return (
    <ol className="flex flex-col gap-2.5">
      {stages.map((s, i) => {
        const running = s.status === "RUNNING";
        const done = s.status === "COMPLETED";
        const failed = s.status === "FAILED";
        return (
          <li
            key={s.stageCode + i}
            className={`relative flex h-[64px] items-center overflow-hidden rounded-2xl px-6 ${running ? "bg-accent text-white" : failed ? "bg-error-soft" : done ? "bg-white ring-1 ring-line" : "bg-surface"}`}
            data-status={s.status}
          >
            {running && <div className="running-stripes absolute inset-0" />}
            <span
              className={`relative flex h-[42px] w-[42px] flex-none items-center justify-center rounded-full text-[22px] font-extrabold ${
                running ? "bg-white text-accent" : done ? "bg-success text-white" : failed ? "bg-error text-white" : "bg-white text-muted ring-2 ring-line"
              }`}
            >
              {done ? <CheckIcon size={28} strokeWidth={3} /> : failed ? <AlertIcon size={26} /> : i + 1}
            </span>
            <span className={`relative ml-5 flex-1 text-[24px] font-bold ${running ? "" : done ? "text-ink" : failed ? "text-error" : "text-muted"}`}>{pick(s.stageName, s.stageNameEn)}</span>
            <span
              className={`relative rounded-full px-4 py-1.5 text-[18px] font-bold ${
                running ? "bg-white/20 text-white" : done ? "bg-success-soft text-success" : failed ? "bg-error text-white" : "text-muted"
              }`}
            >
              {t(`wash.stage.${s.status}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
