package com.dsh.deskclock;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.TimeUnit;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.net.ssl.HttpsURLConnection;

/** The authenticated, read-only protocol shared by the USB and Wi-Fi listeners. */
final class PcMonitorTransport {
    private static final String ENDPOINT = "http://127.0.0.1:38765/v1/performance";
    private static final int MAX_BYTES = 64 * 1024;
    private static final char[] HEX = "0123456789abcdef".toCharArray();
    private static final SecureRandom RANDOM = new SecureRandom();

    static final class AuthenticationException extends IOException { }

    private PcMonitorTransport() { }

    static String newCode() {
        byte[] bytes = new byte[16];
        RANDOM.nextBytes(bytes);
        return hex(bytes);
    }

    private static String hex(byte[] bytes) {
        char[] result = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            int value = bytes[i] & 0xff;
            result[2 * i] = HEX[value >>> 4];
            result[2 * i + 1] = HEX[value & 15];
        }
        return new String(result);
    }

    private static String sign(String code, String prefix, byte[] body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(code.getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
            mac.update(prefix.getBytes(StandardCharsets.US_ASCII));
            if (body != null) { mac.update(body); }
            return hex(mac.doFinal());
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("HmacSHA256 unavailable", error);
        }
    }

    static String read(String code) throws IOException {
        return read(ENDPOINT, code, null);
    }

    static String read(PcWifiProfile profile) throws IOException {
        return read("https://" + profile.host + ":38766/v1/performance", profile.code, profile);
    }

    private static String read(String endpoint, String code, PcWifiProfile profile) throws IOException {
        String nonce = newCode();
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint).openConnection(Proxy.NO_PROXY);
        if (profile != null) { profile.configure((HttpsURLConnection) connection); }
        connection.setConnectTimeout(1500);
        connection.setReadTimeout(3500);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("X-Shijing-Nonce", nonce);
        connection.setRequestProperty("X-Shijing-Proof", sign(code, "request:" + nonce, null));
        try {
            int status = connection.getResponseCode();
            if (status == HttpURLConnection.HTTP_UNAUTHORIZED || status == HttpURLConnection.HTTP_FORBIDDEN) {
                throw new AuthenticationException();
            }
            if (status != HttpURLConnection.HTTP_OK || connection.getContentLength() > MAX_BYTES) {
                throw new IOException("Invalid bridge response");
            }
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(4);
            ByteArrayOutputStream response = new ByteArrayOutputStream();
            try (InputStream stream = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                int count;
                while ((count = stream.read(buffer)) != -1) {
                    if (response.size() + count > MAX_BYTES || System.nanoTime() > deadline) {
                        throw new IOException("Bridge response limit exceeded");
                    }
                    response.write(buffer, 0, count);
                }
            }
            byte[] body = response.toByteArray();
            String signature = connection.getHeaderField("X-Shijing-Signature");
            String expected = sign(code, "response:" + nonce + "\n", body);
            if (signature == null || signature.length() != expected.length()
                    || !MessageDigest.isEqual(signature.getBytes(StandardCharsets.US_ASCII),
                            expected.getBytes(StandardCharsets.US_ASCII))) {
                throw new AuthenticationException();
            }
            return new String(body, StandardCharsets.UTF_8);
        } finally {
            connection.disconnect();
        }
    }
}
