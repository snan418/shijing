package com.dsh.deskclock;

import java.net.URI;
final class NjtechPortal {
    static final String SIGN_IN = "https://jwgl.njtech.edu.cn/sso/ktiotlogin";
    private static final String HOST = "jwgl.njtech.edu.cn";

    private NjtechPortal() { }

    static boolean isSchoolPage(String host) {
        return HOST.equalsIgnoreCase(host) || "jwc.njtech.edu.cn".equalsIgnoreCase(host) || isIdentityPage(host);
    }

    static boolean isIdentityPage(String host) {
        return "u.njtech.edu.cn".equalsIgnoreCase(host) || "i.njtech.edu.cn".equalsIgnoreCase(host);
    }

    static String httpsAddress(String address) {
        try {
            URI uri = URI.create(address);
            if (!"http".equalsIgnoreCase(uri.getScheme()) || !isSchoolPage(uri.getHost())
                    || uri.getRawUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 80)) {
                return null;
            }
            // Keep the school's registered OAuth redirect URI intact. Only upgrade the
            // browser navigation back to the same campus host.
            return "https://" + uri.getHost() + uri.getRawPath()
                    + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery())
                    + (uri.getRawFragment() == null ? "" : "#" + uri.getRawFragment());
        } catch (IllegalArgumentException error) {
            return null;
        }
    }
}
