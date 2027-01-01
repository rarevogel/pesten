package nl.rarevogel.pesten;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Kleine webserver + WebSocket-server voor het thuisnetwerk.
 * GET /        -> de spelpagina (zodat spelers zonder app in de browser meedoen)
 * GET /ws      -> WebSocket; berichten gaan naar de Listener (de host in de WebView)
 * Geen Android-code hier, zodat de klasse ook op een pc te testen is.
 */
public class LanServer {
    public interface Listener { void onOpen(int id); void onMessage(int id, String text); void onClose(int id); }
    public interface Assets { byte[] get(String path); }

    private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private final Assets assets;
    private final Listener listener;
    private ServerSocket server;
    private volatile boolean running;
    private int nextId = 1;
    private final Map<Integer, Conn> conns = new ConcurrentHashMap<>();

    public LanServer(Assets assets, Listener listener) { this.assets = assets; this.listener = listener; }

    /** Start op de eerste vrije poort vanaf 'port'. Geeft de poort terug, of -1. */
    public synchronized int start(int port) {
        if (running) return server.getLocalPort();
        for (int p = port; p < port + 10; p++) {
            try {
                server = new ServerSocket();
                server.setReuseAddress(true);
                server.bind(new InetSocketAddress(p));
                running = true;
                Thread t = new Thread(new Runnable() { public void run() { acceptLoop(); } }, "lan-accept");
                t.setDaemon(true);
                t.start();
                return p;
            } catch (IOException e) { try { server.close(); } catch (Exception x) { } }
        }
        return -1;
    }

    public synchronized void stop() {
        running = false;
        try { if (server != null) server.close(); } catch (IOException e) { }
        for (Conn c : conns.values()) c.close();
        conns.clear();
    }

    public void send(int id, String text) {
        Conn c = conns.get(id);
        if (c != null) c.sendText(text);
    }

    private void acceptLoop() {
        while (running) {
            try {
                final Socket s = server.accept();
                s.setTcpNoDelay(true);
                Thread t = new Thread(new Runnable() { public void run() { handle(s); } }, "lan-conn");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private static String readLine(InputStream in) throws IOException {
        StringBuilder sb = new StringBuilder();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') sb.append((char) c);
            if (sb.length() > 8192) throw new IOException("regel te lang");
        }
        if (c == -1 && sb.length() == 0) return null;
        return sb.toString();
    }

    private void handle(Socket s) {
        try {
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            String req = readLine(in);
            if (req == null) { s.close(); return; }
            Map<String, String> h = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int i = line.indexOf(':');
                if (i > 0) h.put(line.substring(0, i).trim().toLowerCase(Locale.ROOT), line.substring(i + 1).trim());
            }
            String[] parts = req.split(" ");
            String path = parts.length > 1 ? parts[1] : "/";
            int q = path.indexOf('?'); if (q >= 0) path = path.substring(0, q);
            if (path.equals("/ws") && "websocket".equalsIgnoreCase(h.get("upgrade"))) {
                String key = h.get("sec-websocket-key");
                MessageDigest sha = MessageDigest.getInstance("SHA-1");
                String accept = Base64.getEncoder().encodeToString(sha.digest((key + GUID).getBytes(StandardCharsets.ISO_8859_1)));
                out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
                out.flush();
                int id;
                synchronized (this) { id = nextId++; }
                Conn c = new Conn(id, s, in, out);
                conns.put(id, c);
                listener.onOpen(id);
                c.readLoop();
                return;
            }
            if (path.equals("/")) path = "/index.html";
            byte[] body = assets.get(path.substring(1));
            String status = "200 OK";
            String type = path.endsWith(".html") ? "text/html; charset=utf-8" : path.endsWith(".png") ? "image/png" : "application/octet-stream";
            if (body == null) { status = "404 Not Found"; body = "Niet gevonden".getBytes(StandardCharsets.UTF_8); type = "text/plain; charset=utf-8"; }
            out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length + "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
            out.write(body);
            out.flush();
            s.close();
        } catch (Exception e) {
            try { s.close(); } catch (IOException x) { }
        }
    }

    private class Conn {
        final int id; final Socket s; final InputStream in; final OutputStream out;
        volatile boolean open = true;
        Conn(int id, Socket s, InputStream in, OutputStream out) { this.id = id; this.s = s; this.in = in; this.out = out; }

        void readLoop() {
            ByteArrayOutputStream msg = new ByteArrayOutputStream();
            try {
                while (open) {
                    int b0 = in.read(); if (b0 < 0) break;
                    int b1 = in.read(); if (b1 < 0) break;
                    boolean fin = (b0 & 0x80) != 0;
                    int op = b0 & 0x0F;
                    boolean masked = (b1 & 0x80) != 0;
                    long len = b1 & 0x7F;
                    if (len == 126) len = (readByte() << 8) | readByte();
                    else if (len == 127) { len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | readByte(); }
                    if (len > 4_000_000) break;
                    byte[] mask = new byte[4];
                    if (masked) readFully(mask);
                    byte[] data = new byte[(int) len];
                    readFully(data);
                    if (masked) for (int i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
                    if (op == 8) break;                                   // sluiten
                    if (op == 9) { sendFrame(0xA, data); continue; }      // ping -> pong
                    if (op == 0xA) continue;
                    if (op == 1 || op == 0) {
                        msg.write(data);
                        if (fin) {
                            String text = new String(msg.toByteArray(), StandardCharsets.UTF_8);
                            msg.reset();
                            listener.onMessage(id, text);
                        }
                    }
                }
            } catch (IOException e) { }
            close();
        }
        int readByte() throws IOException { int b = in.read(); if (b < 0) throw new EOFException(); return b; }
        void readFully(byte[] b) throws IOException {
            int o = 0;
            while (o < b.length) { int n = in.read(b, o, b.length - o); if (n < 0) throw new EOFException(); o += n; }
        }
        synchronized void sendFrame(int op, byte[] data) {
            if (!open) return;
            try {
                ByteArrayOutputStream f = new ByteArrayOutputStream(data.length + 10);
                f.write(0x80 | op);
                if (data.length < 126) f.write(data.length);
                else if (data.length < 65536) { f.write(126); f.write(data.length >> 8); f.write(data.length & 255); }
                else { f.write(127); for (int i = 7; i >= 0; i--) f.write((int) (((long) data.length >> (8 * i)) & 255)); }
                f.write(data);
                out.write(f.toByteArray());
                out.flush();
            } catch (IOException e) { close(); }
        }
        void sendText(String t) { sendFrame(1, t.getBytes(StandardCharsets.UTF_8)); }
        void close() {
            if (!open) return;
            open = false;
            conns.remove(id);
            try { s.close(); } catch (IOException e) { }
            listener.onClose(id);
        }
    }

    /** Het beste adres in het thuisnetwerk (wifi of hotspot). */
    public static String localAddress() {
        String best = null;
        int bestScore = -1;
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName().toLowerCase(Locale.ROOT);
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    int score = 1;
                    if (name.startsWith("wlan") || name.startsWith("wifi")) score = 3;
                    else if (name.startsWith("ap") || name.startsWith("swlan") || name.contains("softap")) score = 2;
                    else if (name.startsWith("rmnet") || name.startsWith("ccmni")) score = 0;
                    if (score > bestScore) { bestScore = score; best = a.getHostAddress(); }
                }
            }
        } catch (Exception e) { }
        return best;
    }
}
