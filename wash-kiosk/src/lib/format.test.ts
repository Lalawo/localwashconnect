import { describe, expect, it } from "vitest";
import { displayPlate, formatMmSs, formatVnd, isValidPlate } from "./format";

describe("format", () => {
  it("biển số Việt Nam", () => {
    expect(displayPlate("51H12345")).toBe("51H-123.45");
    expect(displayPlate("59-X1 123.45")).toBe("59X1-123.45");
    expect(displayPlate("30A9999")).toBe("30A-9999");
    expect(isValidPlate("51H-123.45")).toBe(true);
    expect(isValidPlate("ABC")).toBe(false);
  });
  it("tiền và thời gian", () => {
    expect(formatVnd(120000)).toBe("120.000đ");
    expect(formatMmSs(200)).toBe("03:20");
  });
});
