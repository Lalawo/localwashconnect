package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.fail;

import org.json.JSONObject;
import org.junit.After;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.Supplier;

/** Bộ khung chung cho các kiểm thử chạy cả luồng: Agent + máy chủ giả + PLC giả lập (tăng tốc). */
public abstract class AgentTestBase {
    protected final List<Agent> agents = new ArrayList<>();
    /** Trạm có máy nhận tiền giấy nối vào PLC hay không (đổi trước khi gọi rig). */
    protected boolean driverCash = true;

    @After public void tearDown() { for (Agent a : agents) a.stop(); }

    /** Dây nối tới PLC có thể "rút" để giả lập mất kết nối. */
    protected static final class FlakyIo implements RegisterIo {
        private final RegisterIo inner;
        volatile boolean down;
        FlakyIo(RegisterIo inner) { this.inner = inner; }
        @Override public int[] readInputRegisters(int offset, int count) throws Exception {
            if (down) throw new Exception("rút dây");
            return inner.readInputRegisters(offset, count);
        }
        @Override public void writeHoldingRegisters(int offset, int[] values) throws Exception {
            if (down) throw new Exception("rút dây");
            inner.writeHoldingRegisters(offset, values);
        }
        @Override public void close() { }
    }

    /** Store trong bộ nhớ có ghi lại loại của mọi sự kiện đã vào hàng đợi. */
    protected static final class RecordingStore extends MemoryStore {
        final List<String> types = Collections.synchronizedList(new ArrayList<>());
        @Override public synchronized void enqueueEvent(String id, JSONObject e) {
            super.enqueueEvent(id, e);
            types.add(e.optString("type"));
        }
    }

    protected static final class Rig {
        DemoBackend backend;
        PlcSimulator sim;
        FlakyIo io;
        MemoryStore store;
        Agent agent;
        List<String> events = Collections.synchronizedList(new ArrayList<>());

        JSONObject session() { return agent.snapshot().optJSONObject("session"); }
        JSONObject stage() { JSONObject s = session(); return s == null ? null : s.optJSONObject("stage"); }
        int stageSeq() { JSONObject st = stage(); return st == null ? 0 : st.optInt("seq"); }
        String visitId() { return backend.lastVisitId(); }
    }

    protected Rig rig(MemoryStore store, PlcSimulator sim, KioskSettings s) { return rig(new DemoBackend(), store, sim, s); }

    protected Rig rig(DemoBackend backend, MemoryStore store, PlcSimulator sim, KioskSettings s) {
        Rig r = new Rig();
        r.backend = backend;
        r.store = store != null ? store : new RecordingStore();
        if (r.store instanceof RecordingStore) r.events = ((RecordingStore) r.store).types;
        r.sim = sim != null ? sim : new PlcSimulator(60);
        r.io = new FlakyIo(r.sim);
        RegisterDriver d = new RegisterDriver("simulator", r.io, 50, 2000, 5000, KioskLog.STDOUT, driverCash);
        r.agent = new Agent(r.backend, d, r.store, s != null ? s : fast(), KioskLog.STDOUT);
        agents.add(r.agent);
        r.agent.start();
        return r;
    }

    static KioskSettings fast() {
        KioskSettings s = new KioskSettings();
        s.paymentPollMs = 100;
        s.tickMs = 50;
        s.outboxFlushMs = 200;
        s.doneScreenS = 1;
        s.failScreenS = 1;
        s.expiredScreenS = 1;
        s.positioningTimeoutS = 3;
        s.recoveryWaitS = 2;
        s.anprPollMs = 150;
        s.visitPollMs = 150;
        return s;
    }

    static void waitFor(String what, long ms, Supplier<Boolean> cond) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) { if (cond.get()) return; Thread.sleep(25); }
        fail("Hết giờ chờ: " + what);
    }

    static String state(Agent a) {
        JSONObject s = a.snapshot().optJSONObject("session");
        return s == null ? null : s.optString("state");
    }

    protected void waitSalesOpen(Rig r) throws InterruptedException {
        waitFor("mở bán", 10000, () -> r.agent.snapshot().optBoolean("salesOpen"));
    }

    protected void waitState(Rig r, String st, long ms) throws InterruptedException {
        waitFor("trạng thái " + st, ms, () -> st.equals(state(r.agent)));
    }

    protected void waitStage(Rig r, int seq, long ms) throws InterruptedException {
        waitFor("công đoạn " + seq, ms, () -> r.stageSeq() == seq);
    }

    /** Gói tìm theo mã trong danh sách gửi cho giao diện, null nếu không bán. */
    static JSONObject pkg(Agent a, String id) {
        org.json.JSONArray p = a.snapshot().optJSONArray("packages");
        for (int i = 0; p != null && i < p.length(); i++) if (id.equals(p.optJSONObject(i).optString("id"))) return p.optJSONObject(i);
        return null;
    }

    /** Các sự kiện của một lượt mà máy chủ giả đã nhận, theo thứ tự, dạng gọn "stage.started#1/device". */
    static List<String> washEvents(DemoBackend b, String visitId) {
        List<String> out = new ArrayList<>();
        synchronized (b.received) {
            for (JSONObject e : b.received) {
                if (!visitId.equals(e.optString("visitId"))) continue;
                String t = e.optString("type");
                JSONObject d = e.optJSONObject("data");
                if (t.startsWith("stage.")) out.add(t + "#" + d.optInt("sequenceNo") + "/" + d.optString("source"));
                else if (t.startsWith("wash.") && !t.equals("wash.progress")) out.add(t);
            }
        }
        return out;
    }

    /** Thời điểm (ms) ghi trong sự kiện stage.* của một công đoạn; -1 nếu máy chủ giả chưa nhận. */
    static long eventAt(DemoBackend b, String visitId, String type, int seq) {
        synchronized (b.received) {
            for (JSONObject e : b.received) {
                if (!visitId.equals(e.optString("visitId")) || !type.equals(e.optString("type"))) continue;
                JSONObject d = e.optJSONObject("data");
                if (seq > 0 && (d == null || d.optInt("sequenceNo") != seq)) continue;
                return Agent.parseTime(e.optString("occurredAt"));
            }
        }
        return -1;
    }

    static int count(List<String> list, String prefix) {
        int n = 0;
        for (String s : list) if (s.startsWith(prefix)) n++;
        return n;
    }
}
