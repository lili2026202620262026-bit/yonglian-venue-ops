package cn.yonglian.wenti;

/** Run by run-device.cmd -CheckOnly on the build host. */
public class ServerAddressTest {
    public static void main(String[] args) {
        check(" 192.168.43.2 ", "192.168.43.2:8765");
        check("172.16.5.10:8765", "172.16.5.10:8765");
        check("http://172.20.10.4:8888/mobile/", "172.20.10.4:8888");
        check("localhost", "127.0.0.1:8765");
        check("10。0。0。42：8765", "10.0.0.42:8765");
        check("127.0.0.1:1", "127.0.0.1:1");
        for (String bad : new String[]{null, "", "172.32.0.1", "192.168.300.0", "https://10.0.0.2",
                "10.0.0.1:65536", "10.0.0.1:0", "10.0.0.1@evil.test", "10.0.0.1/../", "file:///etc"}) {
            check(bad, null);
        }
        System.out.println("Server address tests passed.");
    }

    private static void check(String input, String expected) {
        String actual = LanServer.parse(input);
        if (!(expected == null ? actual == null : expected.equals(actual))) {
            throw new AssertionError(input + " -> " + actual);
        }
    }
}
