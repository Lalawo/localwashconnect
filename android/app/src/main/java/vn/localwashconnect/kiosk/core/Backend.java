package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Nhóm API thiết bị /api/device/* của WashConnect (hợp đồng washconnect-device-api/openapi-device.yaml).
 * Dữ liệu giữ nguyên dạng JSON để không vỡ khi backend thêm trường mới.
 */
public interface Backend {
    /** Trả null nếu cấu hình không đổi (HTTP 304). */
    JSONObject getConfig(String currentVersion) throws ApiException;
    JSONObject heartbeat(JSONObject body) throws ApiException;
    JSONObject createVisit(JSONObject body, String idempotencyKey) throws ApiException;
    JSONObject getVisit(String visitId) throws ApiException;
    JSONObject createPaymentIntent(String visitId, String method, String idempotencyKey) throws ApiException;
    JSONObject getPayment(String visitId) throws ApiException;
    JSONObject cancelVisit(String visitId, String reason, String idempotencyKey) throws ApiException;
    /** Trả mảng results [{eventId, status: accepted|duplicate|rejected, error}] */
    JSONArray postEvents(JSONArray events) throws ApiException;
    JSONArray listCommands() throws ApiException;
    void ackCommand(String commandId, String status, String message) throws ApiException;

    /**
     * ANPR: biển số camera vừa đọc ở làn của kiosk này (GET /device/anpr/latest).
     * Trả null nếu chưa có xe nào. Ném ApiException status 404 nếu máy chủ chưa hỗ trợ.
     */
    JSONObject getLatestPlate(int maxAgeSeconds) throws ApiException;

    /**
     * Gửi một lần đọc biển số của camera (POST /device/anpr/events). Máy chủ gắn nó với khoang của khóa thiết bị này và trả về
     * lần đọc cùng xe, khách quen (cùng dạng với getLatestPlate). Gửi lại cùng externalEventId không tạo bản ghi mới.
     */
    JSONObject postPlateEvent(JSONObject body) throws ApiException;

    boolean isDemo();
}
