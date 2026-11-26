package com.dsh.deskclock;

import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

final class PcWifiProfile {
    private static final String FORMAT = "SHIJING1";
    final String host;
    final String code;
    final String pairingText;
    private final SSLSocketFactory factory;

    private PcWifiProfile(String host, String fingerprint, String code) {
        this.host = host;
        this.code = code;
        this.pairingText = FORMAT + ":" + host + ":" + fingerprint + ":" + code;
        byte[] digest = new byte[32];
        for (int i = 0; i < digest.length; i++) {
            digest[i] = (byte) Integer.parseInt(fingerprint.substring(2 * i, 2 * i + 2), 16);
        }
        try {
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, new TrustManager[] { new PinnedCertificate(digest) }, null);
            factory = context.getSocketFactory();
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("TLS unavailable", error);
        }
    }

    static PcWifiProfile parse(String text) {
        if (text == null || text.length() > 200) { return null; }
        String[] fields = text.trim().split(":", -1);
        if (fields.length != 4 || !FORMAT.equals(fields[0]) || !privateIp(fields[1])
                || !fields[2].matches("[0-9a-f]{64}") || !fields[3].matches("[0-9a-f]{32}")) {
            return null;
        }
        return new PcWifiProfile(fields[1], fields[2], fields[3]);
    }

    private static boolean privateIp(String value) {
        String[] fields = value.split("\\.", -1);
        if (fields.length != 4) { return false; }
        int[] octets = new int[4];
        for (int i = 0; i < fields.length; i++) {
            if (!fields[i].matches("0|[1-9][0-9]{0,2}")) { return false; }
            octets[i] = Integer.parseInt(fields[i]);
            if (octets[i] > 255) { return false; }
        }
        return octets[0] == 10
                || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31)
                || (octets[0] == 192 && octets[1] == 168);
    }

    void configure(HttpsURLConnection connection) {
        connection.setSSLSocketFactory(factory);
        // The certificate digest, rather than a DNS name, identifies this manually paired PC.
        URL endpoint = connection.getURL();
        if (!host.equals(endpoint.getHost())) { throw new IllegalArgumentException("Unexpected PC address"); }
        connection.setHostnameVerifier((name, session) -> host.equals(name));
    }

    private static final class PinnedCertificate implements X509TrustManager {
        private final byte[] digest;

        PinnedCertificate(byte[] digest) { this.digest = digest; }

        @Override public void checkClientTrusted(X509Certificate[] chain, String authType)
                throws CertificateException {
            throw new CertificateException("Client certificates are not used");
        }

        @Override public void checkServerTrusted(X509Certificate[] chain, String authType)
                throws CertificateException {
            if (chain == null || chain.length == 0) { throw new CertificateException("Missing PC certificate"); }
            X509Certificate server = chain[0];
            server.checkValidity();
            try {
                byte[] actual = MessageDigest.getInstance("SHA-256").digest(server.getEncoded());
                if (!MessageDigest.isEqual(digest, actual)) { throw new CertificateException("PC certificate changed"); }
            } catch (GeneralSecurityException error) {
                throw new CertificateException("Could not verify PC certificate", error);
            }
        }

        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }
}
