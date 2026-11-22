package com.dsh.deskclock;

import java.net.URI;
import java.util.regex.Pattern;

final class NjtechPortal {
    static final String DASHBOARD = "https://jwgl.njtech.edu.cn/";
    private static final String HOST = "jwgl.njtech.edu.cn";
    private static final String CALLBACK_PATH = "/sso/ktiotlogin";
    private static final Pattern SUCCESS = Pattern.compile("(^|&)status=success(&|$)");

    private NjtechPortal() { }

    static boolean isSchoolPage(String host) {
        return HOST.equalsIgnoreCase(host) || isIdentityPage(host);
    }

    static boolean isIdentityPage(String host) {
        return "u.njtech.edu.cn".equalsIgnoreCase(host) || "i.njtech.edu.cn".equalsIgnoreCase(host);
    }

    static String secureCallback(String address) {
        try {
            URI uri = URI.create(address);
            String query = uri.getRawQuery();
            if (!"http".equalsIgnoreCase(uri.getScheme()) || !HOST.equalsIgnoreCase(uri.getHost())
                    || uri.getRawUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 80)
                    || !CALLBACK_PATH.equals(uri.getRawPath()) || query == null
                    || !SUCCESS.matcher(query).find() || uri.getRawFragment() != null) {
                return null;
            }
            // Keep the school's registered OAuth redirect URI intact. Only upgrade the
            // browser navigation back to the same campus host.
            return "https://" + HOST + CALLBACK_PATH + "?" + query;
        } catch (IllegalArgumentException error) {
            return null;
        }
    }
}
