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

    boolean isDemo();
}
