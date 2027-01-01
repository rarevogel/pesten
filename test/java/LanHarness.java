import nl.rarevogel.pesten.LanServer;
import java.nio.file.*;

/** Test op de pc: LanServer op 8765 (spelers) + een tweede op 8799 die de host-pagina verbindt. */
public class LanHarness {
    static LanServer lan, ctl;
    static volatile int ctlId = -1;
    static String q(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\""; }
    public static void main(String[] a) throws Exception {
        final byte[] page = Files.readAllBytes(Paths.get(a[0]));
        lan = new LanServer(new LanServer.Assets() { public byte[] get(String p) { return p.equals("index.html") ? page : null; } },
            new LanServer.Listener() {
                public void onOpen(int id) { tell("{\"ev\":\"open\",\"id\":" + id + "}"); }
                public void onMessage(int id, String t) { tell("{\"ev\":\"msg\",\"id\":" + id + ",\"text\":" + q(t) + "}"); }
                public void onClose(int id) { tell("{\"ev\":\"close\",\"id\":" + id + "}"); }
            });
        ctl = new LanServer(new LanServer.Assets() { public byte[] get(String p) { return null; } },
            new LanServer.Listener() {
                public void onOpen(int id) { ctlId = id; }
                public void onMessage(int id, String t) {       // "id|tekst"
                    int i = t.indexOf('|');
                    lan.send(Integer.parseInt(t.substring(0, i)), t.substring(i + 1));
                }
                public void onClose(int id) { }
            });
        System.out.println("lan " + lan.start(8765) + " ctl " + ctl.start(8799) + " ip " + LanServer.localAddress());
        Thread.sleep(Long.MAX_VALUE);
    }
    static void tell(String s) { if (ctlId > 0) ctl.send(ctlId, s); }
}
