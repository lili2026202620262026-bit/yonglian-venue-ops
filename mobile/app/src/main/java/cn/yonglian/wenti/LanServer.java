package cn.yonglian.wenti;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** IPv4 hotspot hosts and ADB loopback. No credentials, fragments or arbitrary paths. */
final class LanServer {
    private static final Pattern ADDRESS = Pattern.compile(
            "(?:http://)?(localhost|[0-9]{1,3}(?:\\.[0-9]{1,3}){3})(?::([0-9]{1,5}))?(?:/mobile)?/?",
            Pattern.CASE_INSENSITIVE);

    static String parse(String input) {
        if (input == null) return null;
        Matcher m = ADDRESS.matcher(input.trim().replace('。', '.').replace('：', ':').replace('．', '.'));
        if (!m.matches()) return null;
        String host = m.group(1);
        if ("localhost".equalsIgnoreCase(host)) host = "127.0.0.1";
        String[] octets = host.split("\\.");
        int a = Integer.parseInt(octets[0]);
        int b = Integer.parseInt(octets[1]);
        int c = Integer.parseInt(octets[2]);
        int d = Integer.parseInt(octets[3]);
        if (b > 255 || c > 255 || d > 255) return null;
        boolean local = a == 10 || a == 127 || (a == 192 && b == 168)
                || (a == 172 && b >= 16 && b <= 31) || (a == 169 && b == 254)
                || (a == 100 && b >= 64 && b <= 127);
        if (!local) return null;
        int port = m.group(2) == null ? 8765 : Integer.parseInt(m.group(2));
        if (port < 1 || port > 65535) return null;
        return a + "." + b + "." + c + "." + d + ":" + port;
    }
}
