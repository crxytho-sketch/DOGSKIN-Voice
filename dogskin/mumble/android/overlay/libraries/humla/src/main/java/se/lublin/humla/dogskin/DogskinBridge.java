/*
 * DOGSKIN Voice - client of the DOGSKIN Bridge.
 *
 * Asks the bridge (on the voice server, port 9060) about once every 120 ms where this player and everyone they may
 * hear stand in Minecraft, their mic mode, room sound and personal volumes, and tells it when we talk.
 * The audio mixer reads the latest snapshot; the app gets told when the mic item switches on or off.
 *
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;

public final class DogskinBridge {
    private static final String TAG = "DogskinBridge";
    private static final long POLL_MS = 120, CALM_MS = 300; // the second one while nobody is near and nobody talks
    private static final Object WAKE = new Object();
    private static boolean sHurry;
    private static final long STALE_MS = 3000;

    public static final int MODE_OFF = 0;
    public static final int MODE_NEAR = 1;
    public static final int MODE_WORLD = 2;
    public static final int MODE_GROUP = 3;

    /** Told on the main thread when the mic item switches: muted = mic item off. */
    public interface Listener {
        void onMicItem(boolean muted);
    }

    public static final class Other {
        public final float x, y, z, range, echo, delay, muffle;
        public final int mode;
        /** Talks to us through a crystal. */
        public final boolean call;

        Other(float x, float y, float z, int mode, float range, float echo, float delay, float muffle, boolean call) {
            this.call = call;
            this.x = x;
            this.y = y;
            this.z = z;
            this.mode = mode;
            this.range = range;
            this.echo = echo;
            this.delay = delay;
            this.muffle = muffle;
        }
    }

    public static final class Snapshot {
        public final long at;
        public final boolean fx;
        public final float x, y, z, yaw, pitch, echo, delay, muffle;
        public final int mode, group;
        public final boolean deaf;
        /** lower-case name -> player we may hear */
        public final Map<String, Other> others;
        /** lower-case name -> percent */
        public final Map<String, Integer> volumes;

        Snapshot(long at, boolean fx, float x, float y, float z, float yaw, float pitch, int mode, int group,
                 boolean deaf, float echo, float delay, float muffle, Map<String, Other> others,
                 Map<String, Integer> volumes) {
            this.at = at;
            this.fx = fx;
            this.x = x;
            this.y = y;
            this.z = z;
            this.yaw = yaw;
            this.pitch = pitch;
            this.mode = mode;
            this.group = group;
            this.deaf = deaf;
            this.echo = echo;
            this.delay = delay;
            this.muffle = muffle;
            this.others = others;
            this.volumes = volumes;
        }
    }

    private static volatile Snapshot sSnapshot;
    private static volatile boolean sTalking;
    private static volatile String sStatus = "";
    private static Thread sThread;
    private static volatile boolean sRunning;
    /** Made up for this connection and told only to the voice server: shows the bridge that it is really us asking. */
    private static volatile String sKey = "";

    public static String newKey() {
        final String abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
        java.security.SecureRandom random = new java.security.SecureRandom();
        StringBuilder key = new StringBuilder();
        for (int i = 0; i < 32; i++) key.append(abc.charAt(random.nextInt(abc.length())));
        return sKey = key.toString();
    }

    private DogskinBridge() {
    }

    /** Same player whatever an app did to the name: case, %20 / _ for spaces, double spaces. */
    public static String norm(String name) {
        if (name == null) return "";
        return name.replace("%20", " ").replace('_', ' ').toLowerCase(Locale.ROOT).trim().replaceAll(" +", " ");
    }

    /** Latest data, or null when the bridge is not answering (then everyone is heard like plain Mumble). */
    public static Snapshot snapshot() {
        Snapshot s = sSnapshot;
        if (s == null || System.currentTimeMillis() - s.at > STALE_MS) return null;
        return s;
    }

    /** "", "noGame", "notInGame" or a connection error. */
    public static String status() {
        return sStatus;
    }

    public static boolean talking() {
        return sTalking;
    }

    public static void setTalking(boolean talking) {
        boolean begun = talking && !sTalking;
        sTalking = talking;
        if (begun) hurry();
    }

    /**
     * Where the bridge runs: "DOGSKIN @ host:port" in the root channel name, "dogskin-bridge=host:port" in its
     * description, otherwise the Mumble server's own address with the default port.
     */
    public static String[] findBridge(String rootName, String rootDescription, String mumbleHost) {
        String[] fromName = parse(rootName, true);
        if (fromName != null) return fromName;
        String[] fromDesc = parse(rootDescription, false);
        if (fromDesc != null) return fromDesc;
        return new String[]{mumbleHost, String.valueOf(DogskinConfig.defaultBridgePort)};
    }

    private static String[] parse(String text, boolean at) {
        if (text == null) return null;
        int i;
        if (at) {
            i = text.lastIndexOf('@');
            if (i < 0) return null;
            i++;
        } else {
            i = text.indexOf("dogskin-bridge=");
            if (i < 0) return null;
            i += 15;
        }
        while (i < text.length() && text.charAt(i) == ' ') i++;
        StringBuilder host = new StringBuilder();
        while (i < text.length()) {
            char c = text.charAt(i);
            if (Character.isLetterOrDigit(c) || c == '.' || c == '-') host.append(c);
            else break;
            i++;
        }
        if (host.length() == 0) return null;
        String port = String.valueOf(DogskinConfig.defaultBridgePort);
        if (i < text.length() && text.charAt(i) == ':') {
            StringBuilder p = new StringBuilder();
            i++;
            while (i < text.length() && Character.isDigit(text.charAt(i))) p.append(text.charAt(i++));
            if (p.length() > 0) port = p.toString();
        }
        return new String[]{host.toString(), port};
    }

    public static synchronized void start(final String host, final int port, final String name, final Listener listener) {
        stop();
        sRunning = true;
        sSnapshot = null;
        sStatus = "";
        final Handler main = new Handler(Looper.getMainLooper());
        sThread = new Thread(new Runnable() {
            @Override
            public void run() {
                int lastMode = -1;
                while (sRunning) {
                    long t0 = System.currentTimeMillis();
                    try {
                        String url = "http://" + host + ":" + port + "/v1/me?n=" + URLEncoder.encode(name, "UTF-8")
                                + "&t=" + (sTalking ? 1 : 0) + "&c=android" + (sKey.isEmpty() ? "" : "&k=" + sKey);
                        JSONObject o = new JSONObject(get(url));
                        if (o.optBoolean("ok", false)) {
                            Snapshot s = parse(o);
                            sSnapshot = s;
                            sStatus = "";
                            if (s.mode != lastMode) {
                                final boolean firstOrSwitch = lastMode == -1 || (s.mode == MODE_OFF) != (lastMode == MODE_OFF);
                                final boolean muted = s.mode == MODE_OFF;
                                lastMode = s.mode;
                                if (firstOrSwitch && listener != null) {
                                    main.post(new Runnable() {
                                        @Override
                                        public void run() {
                                            if (sRunning) listener.onMicItem(muted);
                                        }
                                    });
                                }
                            }
                        } else {
                            sSnapshot = null;
                            String why = o.optString("why", "");
                            if (why.equals("otherDevice") && !why.equals(sStatus)) main.post(DogskinBridge::tellOtherDevice);
                            sStatus = why;
                        }
                    } catch (Exception e) {
                        sSnapshot = null;
                        sStatus = "bridge: " + e.getClass().getSimpleName();
                        Log.v(TAG, "poll failed: " + e);
                        try {
                            Thread.sleep(1000);
                        } catch (InterruptedException ie) {
                            return;
                        }
                    }
                    long wait = POLL_MS - (System.currentTimeMillis() - t0);
                    try {
                        if (wait > 0) Thread.sleep(wait);
                        Snapshot s = sSnapshot;
                        if (s != null && s.others.isEmpty() && !sTalking) {
                            synchronized (WAKE) {
                                if (!sHurry) WAKE.wait(CALM_MS - POLL_MS);
                            }
                        }
                        synchronized (WAKE) {
                            sHurry = false;
                        }
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
        }, "DogskinBridge");
        sThread.setDaemon(true);
        sThread.start();
        Log.i(TAG, "bridge " + host + ":" + port + " as " + name);
    }

    /** Something has begun (we talk, or somebody is heard who was not near a moment ago): ask again at once. */
    public static void hurry() {
        synchronized (WAKE) {
            sHurry = true;
            WAKE.notifyAll();
        }
    }

    private static void tellOtherDevice() {
        android.content.Context c = DogskinConfig.appContext;
        if (c == null) return;
        try {
            android.widget.Toast.makeText(c, "ชื่อนี้เคยใช้กับเครื่องอื่น ถ้าเป็นคุณ พิมพ์ /dogskin:voice ในเกมหนึ่งครั้ง",
                    android.widget.Toast.LENGTH_LONG).show();
        } catch (RuntimeException e) {
            Log.w(TAG, "toast: " + e);
        }
    }

    public static synchronized void stop() {
        sRunning = false;
        if (sThread != null) {
            sThread.interrupt();
            sThread = null;
        }
        sSnapshot = null;
        sTalking = false;
    }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(1500);
        c.setReadTimeout(1500);
        c.setUseCaches(false);
        // no disconnect(): the connection stays alive for the next poll
        InputStream in = c.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toString("UTF-8");
    }

    private static float f(JSONArray a, int i, float def) {
        return a == null || a.length() <= i ? def : (float) a.optDouble(i, def);
    }

    static Snapshot parse(JSONObject o) {
        JSONObject me = o.optJSONObject("me");
        if (me == null) me = new JSONObject();
        JSONArray p = me.optJSONArray("p");
        JSONArray e = me.optJSONArray("e");
        Map<String, Other> others = new HashMap<>();
        JSONArray list = o.optJSONArray("o");
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                JSONArray q = list.optJSONArray(i);
                if (q == null || q.length() < 6) continue;
                JSONArray qe = q.optJSONArray(6);
                others.put(norm(q.optString(0, "")), new Other(
                        f(q, 1, 0), f(q, 2, 0), f(q, 3, 0), q.optInt(4, 0), f(q, 5, 30),
                        f(qe, 0, 0), f(qe, 1, 0.05f), f(qe, 2, 0), q.optInt(7, 0) == 1));
            }
        }
        Map<String, Integer> volumes = new HashMap<>();
        JSONObject v = o.optJSONObject("v");
        if (v != null) {
            Iterator<String> keys = v.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                volumes.put(norm(k), v.optInt(k, 100));
            }
        }
        return new Snapshot(System.currentTimeMillis(), o.optBoolean("fx", true),
                f(p, 0, 0), f(p, 1, 0), f(p, 2, 0),
                (float) me.optDouble("y", 0), (float) me.optDouble("pt", 0),
                me.optInt("m", 0), me.optInt("g", -1), me.optBoolean("df", false),
                f(e, 0, 0), f(e, 1, 0.05f), f(e, 2, 0),
                Collections.unmodifiableMap(others), Collections.unmodifiableMap(volumes));
    }
}
