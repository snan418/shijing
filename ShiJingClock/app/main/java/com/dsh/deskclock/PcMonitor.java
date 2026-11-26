package com.dsh.deskclock;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import javax.net.ssl.SSLHandshakeException;
import org.json.JSONException;
import org.json.JSONObject;

final class PcMonitor {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService reader = Executors.newSingleThreadExecutor();
    private final Consumer<String> update;
    private final String pairingCode;
    private final SharedPreferences prefs;
    private volatile Options options;
    private final Runnable poll = this::poll;
    private volatile boolean enabled;
    private volatile boolean foreground;
    private boolean inFlight;
    private volatile boolean closed;
    private int generation;

    private static final class Options {
        final String mode;
        final PcWifiProfile wifi;

        Options(String mode, PcWifiProfile wifi) {
            this.mode = mode;
            this.wifi = wifi;
        }
    }

    PcMonitor(Context context, Consumer<String> update) {
        this.update = update;
        prefs = context.getSharedPreferences("pc_monitor", Context.MODE_PRIVATE);
        String saved = prefs.getString("pairing_code", "");
        if (!saved.matches("[0-9a-f]{32}")) {
            saved = PcMonitorTransport.newCode();
            prefs.edit().putString("pairing_code", saved).apply();
        }
        pairingCode = saved;
        String mode = prefs.getString("connection_mode", "usb");
        options = new Options(validMode(mode) ? mode : "usb",
                PcWifiProfile.parse(prefs.getString("wifi_profile", "")));
    }

    String pairingCode() { return pairingCode; }

    private static boolean validMode(String mode) {
        return "usb".equals(mode) || "wifi".equals(mode) || "auto".equals(mode);
    }

    String connectionSettings() {
        Options current = options;
        return "{\"mode\":" + JSONObject.quote(current.mode)
                + ",\"host\":" + JSONObject.quote(current.wifi == null ? "" : current.wifi.host)
                + ",\"hasWifi\":" + (current.wifi != null) + "}";
    }

    synchronized String saveConnection(String mode, String pairingText, boolean clearWifi) {
        if (!validMode(mode)) { return "请选择 USB、Wi-Fi 或自动连接"; }
        PcWifiProfile wifi = clearWifi ? null : options.wifi;
        if (!clearWifi && pairingText != null && !pairingText.trim().isEmpty()) {
            wifi = PcWifiProfile.parse(pairingText);
            if (wifi == null) { return "配对信息格式不正确，请从 Windows 版重新复制完整配对信息"; }
        }
        if (mode.equals("wifi") && wifi == null) {
            if (!clearWifi) { return "请先粘贴 Windows 版的 Wi-Fi 配对信息"; }
            mode = "usb";
        }
        SharedPreferences.Editor edit = prefs.edit().putString("connection_mode", mode);
        if (wifi == null) { edit.remove("wifi_profile"); }
        else { edit.putString("wifi_profile", wifi.pairingText); }
        if (!edit.commit()) { return "连接设置保存失败，请重试"; }
        options = new Options(mode, wifi);
        main.post(this::refresh);
        return "";
    }

    void setEnabled(boolean enabled) {
        if (this.enabled == enabled) { return; }
        this.enabled = enabled;
        refresh();
    }

    void setForeground(boolean foreground) {
        if (this.foreground == foreground) { return; }
        this.foreground = foreground;
        refresh();
    }

    void close() {
        closed = true;
        refresh();
        reader.shutdownNow();
    }

    private boolean active() { return enabled && foreground && !closed; }

    private void refresh() {
        generation++;
        main.removeCallbacks(poll);
        if (active()) {
            update.accept(status("waiting", "正在连接电脑端", options.mode));
            main.post(poll);
        }
    }

    private void poll() {
        if (!active() || inFlight) { return; }
        final int attempt = generation;
        final Options connection = options;
        inFlight = true;
        reader.execute(() -> {
            JSONObject result = read(connection);
            main.post(() -> {
                inFlight = false;
                if (!active()) { return; }
                if (attempt == generation && options == connection) {
                    update.accept(result.toString());
                    main.postDelayed(poll, 2000);
                } else {
                    main.post(poll);
                }
            });
        });
    }

    private JSONObject read(Options connection) {
        if (connection.mode.equals("wifi")) {
            if (connection.wifi == null) {
                return result("disconnected", "请先填写 Windows 版的 Wi-Fi 配对信息", "wifi");
            }
            return readOver(connection.wifi);
        }
        JSONObject usb = readOver(null);
        if (!connection.mode.equals("auto") || connection.wifi == null || !active() || options != connection
                || usb.optString("status").equals("connected")) {
            return usb;
        }
        JSONObject wifi = readOver(connection.wifi);
        return usb.optString("status").equals("waiting") && !wifi.optString("status").equals("connected")
                ? usb : wifi;
    }

    private JSONObject readOver(PcWifiProfile wifi) {
        boolean wireless = wifi != null;
        String transport = wireless ? "wifi" : "usb";
        try {
            String body = wireless ? PcMonitorTransport.read(wifi) : PcMonitorTransport.read(pairingCode);
            JSONObject response = new JSONObject(body);
            String state = response.optString("status");
            if ((state.equals("connected") && response.optJSONObject("sample") != null) || state.equals("waiting")) {
                return response.put("transport", transport);
            }
            return result("disconnected", "电脑端返回的数据格式不正确", transport);
        } catch (PcMonitorTransport.AuthenticationException error) {
            return result("disconnected", wireless ? "Wi-Fi 配对已失效，请在 Windows 版重新生成并复制配对信息"
                    : "USB 配对校验失败，请在电脑端重新输入手机配对码", transport);
        } catch (SSLHandshakeException error) {
            return result("disconnected", "无法验证电脑的 Wi-Fi 证书，请核对电脑日期时间并重新配对", transport);
        } catch (IOException | JSONException | RuntimeException error) {
            return result("disconnected", wireless ? "请检查电脑端 Wi-Fi 共享、局域网和防火墙"
                    : "请检查 USB 数据线和电脑端 USB 共享", transport);
        }
    }

    private static JSONObject result(String state, String message, String transport) {
        try {
            return new JSONObject().put("status", state).put("message", message).put("transport", transport);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private static String status(String state, String message, String transport) {
        return result(state, message, transport).toString();
    }
}
