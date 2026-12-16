export type WashStageStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

export interface WashStage {
  stageCode: string;
  stageName: string;
  stageNameEn?: string;
  status: WashStageStatus;
  startedAt?: string;
  completedAt?: string;
}

export type MachineState = "IDLE" | "STARTING" | "RUNNING" | "COMPLETED" | "FAILED" | "INTERRUPTED";

/** Trạng thái thật do Wash Controller/MCU báo về (API hoặc WebSocket). */
export interface WashStatus {
  washId: string;
  transactionId: string;
  programId: string;
  machineState: MachineState;
  /** 0..100, MCU tính theo công đoạn đã xong. */
  progress: number;
  remainingSeconds: number;
  stages: WashStage[];
  bayId: string;
  controllerOnline: boolean;
  errorCode?: string;
  errorMessage?: string;
  at: string;
}
