/** 120000 → "120.000đ" */
export function formatVnd(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "đ";
}

/** 200 → "03:20" */
export function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

/** Chuẩn hóa biển số: bỏ dấu cách, gạch, chấm; in hoa. */
export function normalizePlate(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/** "51H12345" → "51H-123.45", "59X112345" → "59X1-123.45", "30A9999" → "30A-9999". */
export function displayPlate(raw: string): string {
  const k = normalizePlate(raw);
  const m = /^(\d{2}[A-Z]{1,2})(\d{4,6})$/.exec(k);
  if (!m) return k;
  let [, head, digits] = m;
  // 6 chữ số: chữ số đầu thuộc seri (xe máy, ví dụ X1), còn lại 5 số.
  if (digits.length === 6) {
    head += digits[0];
    digits = digits.slice(1);
  }
  return head + "-" + (digits.length === 5 ? digits.slice(0, 3) + "." + digits.slice(3) : digits);
}

/** Biển số Việt Nam hợp lệ ở mức tối thiểu (2 số tỉnh + seri + 4-5 số). */
export function isValidPlate(raw: string): boolean {
  return /^\d{2}[A-Z]{1,2}\d{4,6}$/.test(normalizePlate(raw));
}

export function newId(prefix: string): string {
  const rnd = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rnd}`;
}
