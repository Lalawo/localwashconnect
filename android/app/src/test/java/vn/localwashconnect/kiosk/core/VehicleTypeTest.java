package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.List;

/**
 * Trạm bán gói cho nhiều loại xe (VEH-01, VEH-02). Máy chủ gửi mỗi gói một lần cho mỗi loại xe, cùng mã gói, giá riêng.
 * Kiosk phải gửi đúng loại xe khi tạo lượt, nếu không máy chủ tính giá của loại xe đầu tiên và từ chối vì lệch giá.
 */
public class VehicleTypeTest extends AgentTestBase {

    private static int price(Agent a, String id, String vehicleType) {
        JSONArray p = a.snapshot().optJSONArray("packages");
        for (int i = 0; i < p.length(); i++) {
            JSONObject e = p.optJSONObject(i);
            if (id.equals(e.optString("id")) && vehicleType.equals(e.optString("vehicleType"))) return e.optInt("price");
        }
        return -1;
    }

    @Test public void singleType_carOnly_typeStillSent() throws Exception {
        DemoBackend b = new DemoBackend();
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        assertEquals("[\"car\"]", r.agent.snapshot().optJSONArray("vehicleTypes").toString());
        assertNull(r.agent.select("STANDARD", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertEquals("car", b.lastCreateBody.optString("vehicleType"));
    }

    @Test public void motorcycleAndCar_eachTypeItsOwnPrice() throws Exception {
        DemoBackend b = new DemoBackend();
        b.setVehicleTypes("motorcycle", "car");
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        assertEquals("[\"motorcycle\",\"car\"]", r.agent.snapshot().optJSONArray("vehicleTypes").toString());
        assertEquals(15000, price(r.agent, "SELF_BASIC", "motorcycle"));
        assertEquals(30000, price(r.agent, "SELF_BASIC", "car"));

        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr", null, null, null, "car"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertEquals("car", b.lastCreateBody.optString("vehicleType"));
        assertEquals("máy chủ nhận giá của ô tô, không báo lệch giá", 30000, b.lastCreateBody.optInt("expectedAmount"));
        assertEquals(30000, r.session().optInt("amount"));
        r.agent.customerCancel();
        waitFor("đóng phiên", 5000, () -> r.session() == null);
        waitSalesOpen(r);

        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr", null, null, null, "motorcycle"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertEquals("motorcycle", b.lastCreateBody.optString("vehicleType"));
        assertEquals(15000, r.session().optInt("amount"));
    }

    @Test public void motorcycle_automaticWashNotSold() throws Exception {
        DemoBackend b = new DemoBackend();
        b.setVehicleTypes("motorcycle", "car");
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        assertEquals(-1, price(r.agent, "STANDARD", "motorcycle"));
        assertEquals("Gói này không bán cho loại xe đã chọn", r.agent.select("STANDARD", List.of(), "vietqr", null, null, null, "motorcycle"));
        assertNull(r.session());
    }

    @Test public void noTypeGiven_firstTypeLikeServerDefault() throws Exception {
        DemoBackend b = new DemoBackend();
        b.setVehicleTypes("motorcycle", "car");
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        // Giao diện đời cũ không gửi loại xe: kiosk lấy loại đầu tiên, đúng như máy chủ mặc định, nên giá vẫn khớp.
        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertEquals("motorcycle", b.lastCreateBody.optString("vehicleType"));
        assertEquals(15000, b.lastCreateBody.optInt("expectedAmount"));
    }

    @Test public void registeredVehicle_typeComesWithPlate_newVehicleRegisteredWithChosenType() throws Exception {
        DemoBackend b = new DemoBackend();
        b.setVehicleTypes("motorcycle", "car");
        b.registerVehicle("59X212345", "LE VAN CUONG", "motorcycle");
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        b.simulateDetection("59X212345", false);
        waitFor("kiosk thấy biển số", 3000, () -> r.agent.snapshot().optJSONObject("detected") != null);
        JSONObject d = r.agent.snapshot().optJSONObject("detected");
        assertEquals("motorcycle", d.optString("vehicleType"));
        assertTrue(d.optBoolean("registered"));

        // Xe chưa đăng ký: khách chọn loại xe, máy chủ ghi xe mới đúng loại đó.
        b.simulateDetection("30A99999", false);
        waitFor("kiosk thấy biển mới", 3000, () -> {
            JSONObject x = r.agent.snapshot().optJSONObject("detected");
            return x != null && "30A99999".equals(x.optString("plateNumber"));
        });
        assertTrue(r.agent.snapshot().optJSONObject("detected").isNull("vehicleType"));
        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr", "30A99999", "0912345678", "TRAN THI BINH", "motorcycle"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertNotNull(b.ownerOf("30A99999"));
        assertEquals("motorcycle", b.vehicleTypeOf("30A99999"));
    }
}
