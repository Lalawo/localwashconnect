/** Gọi Kiosk Backend / API Gateway. Mọi yêu cầu mang Kiosk ID; thông tin xác thực thiết bị nằm ở backend, không ở trình duyệt. */
export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ApiClient {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown, headers?: Record<string, string>): Promise<T>;
}

export function createApiClient(baseUrl: string, kioskId: string, timeoutMs = 8000): ApiClient {
  async function request<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(baseUrl.replace(/\/$/, "") + path, {
        method,
        headers: { "Content-Type": "application/json", "X-Kiosk-Id": kioskId, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        cache: "no-store",
      });
      const text = await res.text();
      const json = text ? JSON.parse(text) : null;
      if (!res.ok) throw new ApiError(res.status, json?.code ?? "HTTP_" + res.status, json?.message ?? res.statusText);
      return json as T;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, "NETWORK", (e as Error).message || "Mất kết nối");
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    get: (p) => request("GET", p),
    post: (p, b, h) => request("POST", p, b, h),
  };
}

/** Hỏi định kỳ, dừng khi unsubscribe. Dùng khi không có WebSocket. */
export function poll(fn: () => Promise<void>, intervalMs: number): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    if (stopped) return;
    try {
      await fn();
    } catch {
      /* lỗi mạng: thử lại ở lần sau, hook quyết định khi nào báo mất kết nối */
    }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  void tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
