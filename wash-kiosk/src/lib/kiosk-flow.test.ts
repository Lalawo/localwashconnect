import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKioskStore } from "@/store/kiosk.store";
import { createDemoServices } from "@/services/demo/demo-hardware";
import { createKioskFlow } from "./kiosk-flow";
import { canTransition, stepOf } from "./state-machine";
import { kioskConfig } from "@/config/kiosk.config";
import type { PaymentUpdate, TransactionStatus } from "@/types";

function rig() {
  const store = createKioskStore();
  const services = createDemoServices({ autoArrive: false, speed: 60 });
  const flow = createKioskFlow(store, services, kioskConfig);
  const unwatch = flow.watchAnpr();
  return { store, services, flow, unwatch, st: () => store.getState() };
}

const settle = async (p: Promise<unknown>) => {
  await flush();
  await p;
};
const flush = async () => {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(300);
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("state machine", () => {
  it("luồng chính đi đủ 5 bước theo đúng thứ tự", () => {
    const path: TransactionStatus[] = ["IDLE", "VEHICLE_DETECTED", "VEHICLE_CONFIRMED", "SERVICE_SELECTED", "PAYMENT_PENDING", "PAYMENT_CONFIRMED", "WASHING", "COMPLETED"];
    for (let i = 1; i < path.length; i++) expect(canTransition(path[i - 1], path[i])).toBe(true);
    expect(path.map(stepOf)).toEqual(["ANPR", "ANPR", "SERVICE", "SERVICE", "PAYMENT", "WASHING", "WASHING", "COMPLETED"]);
  });

  it("không có đường tắt bỏ qua thanh toán", () => {
    for (const from of ["IDLE", "VEHICLE_DETECTED", "VEHICLE_CONFIRMED", "SERVICE_SELECTED", "PAYMENT_PENDING"] as TransactionStatus[]) {
      expect(canTransition(from, "WASHING")).toBe(false);
      expect(canTransition(from, "COMPLETED")).toBe(false);
    }
  });

  it("store ném lỗi khi gọi sai luồng", () => {
    const store = createKioskStore();
    expect(() => store.getState().washStarted("W1")).toThrow();
    expect(store.getState().status).toBe("IDLE");
  });
});

describe("hành trình khách hàng (Demo Mode)", () => {
  it("4W: nhận diện → chọn Premium → QR do cổng thanh toán xác nhận → MCU rửa xong → hoàn thành", async () => {
    const r = rig();
    r.services.demo!.vehicleArrives("4W");
    await flush();
    expect(r.st().status).toBe("VEHICLE_DETECTED");
    expect(r.st().vehicle).toMatchObject({ displayPlate: "51H-123.45", vehicleType: "4W" });
    expect(r.st().vehicle!.confidence).toBeGreaterThan(0.9);

    await settle(r.flow.confirmVehicle());
    expect(r.st().currentStep).toBe("SERVICE");
    expect(r.st().services.every((s) => s.vehicleTypes.includes("4W"))).toBe(true);
    const premium = r.st().services.find((s) => s.serviceCode === "4W_PREMIUM")!;
    r.flow.selectService(premium);

    await r.flow.proceedToPayment();
    expect(r.st().currentStep).toBe("PAYMENT");
    expect(r.st().paymentOrder?.method).toBe("QR");
    expect(r.st().transaction?.amount).toBe(120000);

    // Không có thanh toán xác nhận thì không bao giờ chạy máy.
    await r.flow.startWash();
    expect(r.st().status).toBe("PAYMENT_PENDING");

    r.services.demo!.gatewayConfirmsPayment();
    await flush();
    expect(r.st().status).toBe("PAYMENT_CONFIRMED");
    await r.flow.startWash();
    expect(r.st().status).toBe("WASHING");
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.st().wash?.stages.some((s) => s.status === "RUNNING" || s.status === "COMPLETED")).toBe(true);
    expect(r.st().wash!.progress).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(20_000);
    expect(r.st().status).toBe("COMPLETED");
    expect(r.st().transaction?.status).toBe("COMPLETED");
    expect(r.st().wash?.stages.every((s) => s.status === "COMPLETED")).toBe(true);
    r.unwatch();
  });

  it("2W: chỉ thấy gói xe máy; tiền mặt nhận đủ mới sang rửa; gửi lệnh rửa đúng một lần", async () => {
    const r = rig();
    const startSpy = vi.spyOn(r.services.washController, "start");
    r.services.demo!.vehicleArrives("2W");
    await flush();
    await settle(r.flow.confirmVehicle());
    expect(r.st().services.map((s) => s.serviceCode)).toEqual(["2W_BASIC", "2W_PREMIUM"]);
    r.flow.selectService(r.st().services[0]);
    await r.flow.proceedToPayment();
    await r.flow.choosePaymentMethod("CASH");
    expect(r.st().paymentOrder?.method).toBe("CASH");

    r.services.demo!.insertCash(20000);
    await flush();
    expect(r.st().amountReceived).toBe(20000);
    expect(r.st().status).toBe("PAYMENT_PENDING");
    // Có tiền trong máy thì không đổi phương thức, không quay lại.
    await r.flow.choosePaymentMethod("QR");
    await r.flow.cancelPayment();
    expect(r.st().paymentMethod).toBe("CASH");
    expect(r.st().status).toBe("PAYMENT_PENDING");

    r.services.demo!.insertCash(10000);
    await flush();
    expect(r.st().status).toBe("PAYMENT_CONFIRMED");
    await Promise.all([r.flow.startWash(), r.flow.startWash()]);
    expect(startSpy).toHaveBeenCalledTimes(1);
    r.unwatch();
  });

  it("camera không đọc được → ANPR_FAILED, khách nhập tay biển số và loại xe", async () => {
    const r = rig();
    r.services.demo!.vehicleArrives("NO_PLATE");
    expect(r.st().status).toBe("ANPR_FAILED");
    await r.flow.enterPlateManually("51a 999.99", "4W");
    expect(r.st().status).toBe("VEHICLE_DETECTED");
    expect(r.st().vehicle).toMatchObject({ plateNumber: "51A99999", displayPlate: "51A-999.99", source: "MANUAL" });
    r.unwatch();
  });

  it("máy lỗi khi đang rửa → MACHINE_ERROR rồi REFUND_PENDING, báo platform", async () => {
    const r = rig();
    const report = vi.spyOn(r.services.transactions, "reportStatus");
    r.services.demo!.vehicleArrives("4W");
    await flush();
    await settle(r.flow.confirmVehicle());
    r.flow.selectService(r.st().services[0]);
    await r.flow.proceedToPayment();
    r.services.demo!.gatewayConfirmsPayment();
    await flush();
    await r.flow.startWash();
    await vi.advanceTimersByTimeAsync(500);
    r.services.demo!.machineError();
    await flush();
    expect(r.st().status).toBe("REFUND_PENDING");
    expect(r.st().error).toMatchObject({ code: "E-PUMP-02", atStep: "WASHING" });
    expect(report.mock.calls.map((c) => c[1])).toEqual(["MACHINE_ERROR", "REFUND_PENDING"]);
    // Không reset được khi... đã sang REFUND_PENDING thì reset được để phục vụ xe sau.
    r.flow.reset();
    expect(r.st().status).toBe("IDLE");
    r.unwatch();
  });

  it("hết thời gian thanh toán → PAYMENT_TIMEOUT, cập nhật thanh toán muộn bị bỏ qua", async () => {
    const r = rig();
    r.services.demo!.vehicleArrives("4W");
    await flush();
    await settle(r.flow.confirmVehicle());
    r.flow.selectService(r.st().services[0]);
    await r.flow.proceedToPayment();
    const pid = r.st().paymentOrder!.paymentId;
    await r.flow.paymentTimedOut();
    expect(r.st().status).toBe("PAYMENT_TIMEOUT");
    const late: PaymentUpdate = { paymentId: pid, status: "PAID", at: new Date().toISOString() };
    r.st().paymentUpdated(late);
    expect(r.st().status).toBe("PAYMENT_TIMEOUT");
    r.unwatch();
  });
});
