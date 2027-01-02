/*
 * DOGSKIN Voice - the main window: the DOGSKIN screens (assets/dogskin) on top of the voice service.
 *
 * The screens are a page that is packed into the app; nothing is loaded from the internet. They send commands with
 * DS.call(name, json) and get the whole state back as app.got(json) whenever something has changed.
 *
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.text.Html;
import android.text.TextUtils;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.preference.PreferenceManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import se.lublin.humla.HumlaService;
import se.lublin.humla.IHumlaSession;
import se.lublin.humla.dogskin.DogskinBridge;
import se.lublin.humla.dogskin.DogskinConfig;
import se.lublin.humla.dogskin.DogskinMic;
import se.lublin.humla.dogskin.DogskinTry;
import se.lublin.humla.model.IChannel;
import se.lublin.humla.model.IMessage;
import se.lublin.humla.model.IUser;
import se.lublin.humla.model.Server;
import se.lublin.humla.model.TalkState;
import se.lublin.humla.util.HumlaException;
import se.lublin.humla.util.HumlaObserver;
import se.lublin.humla.util.MumbleURLParser;
import se.lublin.mumla.app.MumlaActivity;
import se.lublin.mumla.app.ServerConnectTask;
import se.lublin.mumla.db.DatabaseCertificate;
import se.lublin.mumla.db.MumlaDatabase;
import se.lublin.mumla.db.MumlaSQLiteDatabase;
import se.lublin.mumla.preference.CertificateExportActivity;
import se.lublin.mumla.preference.CertificateImportActivity;
import se.lublin.mumla.preference.MumlaCertificateGenerateTask;
import se.lublin.mumla.preference.SettingsActivity;
import se.lublin.mumla.service.IChatMessage;
import se.lublin.mumla.service.IMumlaService;
import se.lublin.mumla.service.MumlaService;
import se.lublin.mumla.util.MumlaTrustStore;

public class DogskinActivity extends AppCompatActivity implements SharedPreferences.OnSharedPreferenceChangeListener {
    private static final String TAG = "DogskinActivity";
    private static final String PAGE = "file:///android_asset/dogskin/index.html";
    private static final int TICK_MS = 100, ASK_MIC_CONNECT = 1, ASK_NOTIFY = 2, ASK_MIC_TRY = 3;
    private static final int BACK_COLOR = 0xFF0B0505;
    static final String NAME = "ds_name", SERVER = "ds_server";

    /** The settings the page may change, by type. Anything else is refused. */
    private static final Set<String> YES_NO = new HashSet<>(Arrays.asList(DogskinPrefs.SPATIAL, DogskinPrefs.DUCK, DogskinPrefs.LEVEL,
            DogskinPrefs.SPEAKER, DogskinPrefs.MIC_BUTTON, DogskinPrefs.ECHO, DogskinPrefs.AGC, DogskinPrefs.HIGHPASS, DogskinPrefs.FX_ON, DogskinPrefs.FX_QUICK,
            Settings.PREF_STAY_AWAKE, Settings.PREF_CHAT_NOTIFY, Settings.PREF_USE_TTS, Settings.PREF_HALF_DUPLEX, Settings.PREF_FORCE_TCP,
            Settings.PREF_AUTO_RECONNECT));
    private static final Set<String> NUMBERS = new HashSet<>(Arrays.asList(DogskinPrefs.OUTPUT, DogskinPrefs.VOL_NEAR, DogskinPrefs.VOL_WORLD,
            DogskinPrefs.VOL_GROUP, DogskinPrefs.VOL_CALL, DogskinPrefs.BASS, DogskinPrefs.SPEECH, DogskinPrefs.TREBLE, DogskinPrefs.WIDTH,
            DogskinPrefs.BALANCE, DogskinPrefs.GATE, DogskinPrefs.MIC_SIZE, DogskinPrefs.MIC_ALPHA, Settings.PREF_AMPLITUDE_BOOST,
            Settings.PREF_THRESHOLD, Settings.PREF_INPUT_QUALITY));
    private static final Set<String> TEXTS = new HashSet<>(Arrays.asList(DogskinPrefs.NOISE, DogskinPrefs.FX, DogskinPrefs.FX_MY[0],
            DogskinPrefs.FX_MY[1], DogskinPrefs.FX_MY[2], DogskinPrefs.FX_MY_NAME[0], DogskinPrefs.FX_MY_NAME[1], DogskinPrefs.FX_MY_NAME[2],
            DogskinPrefs.FX_PINS, Settings.PREF_INPUT_METHOD, NAME));

    private final Handler mHandler = new Handler(Looper.getMainLooper());
    private SharedPreferences mPrefs;
    private Settings mSettings;
    private MumlaDatabase mDatabase;
    private FrameLayout mRoot;
    private WebView mWeb;
    private IMumlaService mService;
    private boolean mReady, mResumed, mBound, mNotifyAsked, mHolding;
    private String mPage = "", mLast = "";
    private int mChatSent = -1, mConnTold;
    private long mResumedAt;
    private Server mPending;
    private X509Certificate mUntrusted;
    private Server mUntrustedServer;
    private JSONObject mLink;

    private final ServiceConnection mConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            mService = ((MumlaService.MumlaBinder) binder).getService();
            mService.setSuppressNotifications(true);
            mService.registerObserver(mObserver);
            mService.clearChatNotifications();
            mChatSent = -1;
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            mService = null;
        }
    };

    private final HumlaObserver mObserver = new HumlaObserver() {
        @Override
        public void onTLSHandshakeFailed(X509Certificate[] chain) {
            if (chain == null || chain.length == 0 || mService == null) return;
            mUntrusted = chain[0];
            mUntrustedServer = mService.getTargetServer();
            JSONObject o = new JSONObject();
            try {
                o.put("print", fingerprint(mUntrusted));
                o.put("host", mUntrustedServer == null ? "" : mUntrustedServer.getHost());
                boolean known = false;
                if (mUntrustedServer != null) {
                    KeyStore store = MumlaTrustStore.getTrustStore(DogskinActivity.this);
                    known = store != null && store.containsAlias(mUntrustedServer.getHost());
                }
                o.put("changed", known);
            } catch (Exception e) {
                Log.w(TAG, "certificate: " + e);
            }
            js("trust", o);
        }

        @Override
        public void onPermissionDenied(String reason) {
            say(TextUtils.isEmpty(reason) ? "เซิร์ฟเวอร์ไม่อนุญาต" : reason);
        }
    };

    // ------------------------------------------------------------------ window

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        mPrefs = PreferenceManager.getDefaultSharedPreferences(this);
        mSettings = Settings.getInstance(this);
        mPrefs.registerOnSharedPreferenceChangeListener(this);
        mDatabase = new MumlaSQLiteDatabase(this);
        mDatabase.open();
        stayAwake();
        setVolumeControlStream(mSettings.isHandsetMode() ? AudioManager.STREAM_VOICE_CALL : AudioManager.STREAM_MUSIC);

        mRoot = new FrameLayout(this);
        mRoot.setBackgroundColor(BACK_COLOR);
        setContentView(mRoot);
        lightIcons();
        // the page stays clear of the status bar, the navigation bar and the keyboard
        mRoot.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            pad(v, in);
            return in;
        });
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        if (!openPage()) return;

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (mWeb == null || !mReady) {
                    moveTaskToBack(true);
                    return;
                }
                // the page closes its own sheet or goes one page back; if there is nothing to close we leave, still connected
                mWeb.evaluateJavascript("app.back()", done -> {
                    if (!"true".equals(done)) moveTaskToBack(true);
                });
            }
        });
        DogskinPrefs.showLastCrash(this);
        if (state == null) {
            DogskinPrefs.askMicButton(this, false);
            link(getIntent());
            firstStart();
        }
    }

    /** White clock and battery on our dark page, whatever theme the phone has. */
    @SuppressWarnings("deprecation")
    private void lightIcons() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            int dark = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (c != null) c.setSystemBarsAppearance(0, dark);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(0);
        }
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(BACK_COLOR);
            getWindow().setNavigationBarColor(0xFF160A09);
        }
    }

    @SuppressWarnings("deprecation")
    private static void pad(View v, WindowInsets in) {
        v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
    }

    /** False: this phone has no working WebView, the old screen is shown instead. */
    @SuppressLint("SetJavaScriptEnabled")
    private boolean openPage() {
        try {
            mReady = false;
            mLast = "";
            mChatSent = -1;
            final WebView w = new WebView(this);
            w.setBackgroundColor(BACK_COLOR);
            w.setOverScrollMode(View.OVER_SCROLL_NEVER);
            w.setHapticFeedbackEnabled(true);
            WebSettings s = w.getSettings();
            s.setJavaScriptEnabled(true);
            s.setAllowFileAccess(false);
            s.setAllowContentAccess(false);
            s.setBlockNetworkLoads(true);
            s.setSupportZoom(false);
            // large letters of the phone are followed, up to what still fits
            s.setTextZoom(Math.round(100 * Math.max(0.9f, Math.min(1.15f, getResources().getConfiguration().fontScale))));
            w.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return true; // the page never leaves itself
                }

                @Override
                @SuppressWarnings("deprecation")
                public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    return true;
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    // a WebView that is too old cannot read the page: then the old screen must do
                    mHandler.postDelayed(() -> {
                        if (view == mWeb && !mReady && mResumed) oldScreen("the page does not start");
                    }, 5000);
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    Log.w(TAG, "the page was closed by Android, opening it again");
                    mRoot.removeAllViews();
                    view.destroy();
                    mWeb = null;
                    if (!isFinishing()) openPage();
                    return true;
                }
            });
            w.addJavascriptInterface(new Calls(), "DS");
            mRoot.addView(w, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
            w.loadUrl(PAGE);
            mWeb = w;
            return true;
        } catch (RuntimeException e) {
            oldScreen("no WebView: " + e);
            return false;
        }
    }

    private void oldScreen(String why) {
        Log.w(TAG, why);
        say("หน้าจอใหม่เปิดไม่ได้ในเครื่องนี้ ใช้หน้าจอแบบเก่าแทน ลองอัปเดต Android System WebView ใน Play Store");
        startActivity(new Intent(this, MumlaActivity.class));
        finish();
    }

    /** Our own certificate is how the voice server knows us again: make one without asking. */
    private void firstStart() {
        if (!mSettings.isFirstRun()) return;
        mSettings.setFirstRun(false);
        if (!mSettings.isUsingCertificate()) newCertificate(true);
    }

    @SuppressWarnings("deprecation")
    private void newCertificate(final boolean use) {
        new MumlaCertificateGenerateTask(this) {
            @Override
            protected void onPostExecute(DatabaseCertificate made) {
                try {
                    super.onPostExecute(made);
                } catch (RuntimeException e) {
                    Log.w(TAG, "window closed meanwhile: " + e);
                }
                if (made != null && use) mSettings.setDefaultCertificateId(made.getId());
                init();
            }
        }.execute();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        link(intent);
    }

    /** mumble://name:password@host:port/ */
    private void link(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getDataString() == null) return;
        try {
            Server s = MumbleURLParser.parseURL(intent.getDataString());
            mLink = new JSONObject().put("n", s.getName() == null ? "" : s.getName()).put("a", s.getHost())
                    .put("p", s.getPort() == 0 ? 64738 : s.getPort())
                    .put("u", s.getUsername() == null ? "" : s.getUsername()).put("w", s.getPassword() == null ? "" : s.getPassword());
            sendLink();
        } catch (Exception e) {
            say("เปิดลิงก์นี้ไม่ได้");
        }
    }

    private void sendLink() {
        if (mLink == null || !mReady) return;
        js("link", mLink);
        mLink = null;
    }

    @Override
    protected void onResume() {
        super.onResume();
        mResumed = true;
        mResumedAt = SystemClock.uptimeMillis();
        if (mWeb != null) mWeb.onResume();
        mBound = bindService(new Intent(this, MumlaService.class), mConnection, 0);
        DogskinMicButton.refreshCurrent();
        init(); // certificates or settings may have been changed on another screen
        mHandler.removeCallbacks(mTick);
        mHandler.post(mTick);
    }

    @Override
    protected void onPause() {
        mResumed = false;
        mHandler.removeCallbacks(mTick);
        hold(false);
        DogskinTry.forget();
        if (mService != null) {
            mService.unregisterObserver(mObserver);
            mService.setSuppressNotifications(false);
        }
        if (mBound) unbindService(mConnection);
        mBound = false;
        mService = null;
        if (mWeb != null) mWeb.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        mPrefs.unregisterOnSharedPreferenceChangeListener(this);
        mDatabase.close();
        if (mWeb != null) {
            mRoot.removeAllViews();
            mWeb.destroy();
            mWeb = null;
        }
        super.onDestroy();
    }

    @Override
    public void onSharedPreferenceChanged(SharedPreferences prefs, String key) {
        if (Settings.PREF_STAY_AWAKE.equals(key)) stayAwake();
    }

    private void stayAwake() {
        if (mSettings.shouldStayAwake()) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent event) {
        if (mService != null && code == mSettings.getPushToTalkKey()) {
            mService.onTalkKeyDown();
            return true;
        }
        return super.onKeyDown(code, event);
    }

    @Override
    public boolean onKeyUp(int code, KeyEvent event) {
        if (mService != null && code == mSettings.getPushToTalkKey()) {
            mService.onTalkKeyUp();
            return true;
        }
        return super.onKeyUp(code, event);
    }

    // ------------------------------------------------------------------ to the page

    private void js(String what, JSONObject data) {
        if (mWeb == null || !mReady) return;
        mWeb.evaluateJavascript("app." + what + "(" + text(data) + ")", null);
    }

    private static String text(JSONObject o) {
        return o.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private void say(String words) {
        Toast.makeText(this, words, Toast.LENGTH_LONG).show();
    }

    private final Runnable mTick = new Runnable() {
        @Override
        public void run() {
            if (!mResumed) return;
            try {
                tell();
            } catch (JSONException | RuntimeException e) {
                Log.w(TAG, "state: " + e);
            }
            mHandler.postDelayed(this, TICK_MS);
        }
    };

    private void tell() throws JSONException {
        if (mWeb == null || !mReady) return;
        // back from the game: the voice service answers a moment later, until then nothing has changed
        if (mService == null && mConnTold != 0 && SystemClock.uptimeMillis() - mResumedAt < 2500) return;
        JSONObject o = new JSONObject();
        HumlaService.ConnectionState state = mService == null ? HumlaService.ConnectionState.DISCONNECTED : mService.getConnectionState();
        o.put("conn", state == HumlaService.ConnectionState.CONNECTED ? 2 : state == HumlaService.ConnectionState.CONNECTING ? 1
                : state == HumlaService.ConnectionState.CONNECTION_LOST ? 3 : 0);
        if (mService != null) {
            if (mUntrusted != null && mService.isReconnecting()) { // first the question about the certificate
                mService.cancelReconnect();
                mService.markErrorShown();
            }
            o.put("again", mService.isReconnecting());
            if (state == HumlaService.ConnectionState.CONNECTION_LOST && !mService.isErrorShown()) o.put("err", error(mService.getConnectionError()));
            if (state == HumlaService.ConnectionState.CONNECTED) room(o);
        }
        JSONObject t = new JSONObject();
        t.put("s", DogskinTry.state()).put("r", DogskinTry.recorded());
        if (DogskinTry.state() == DogskinTry.RECORDING)
            t.put("left", Math.max(1, (int) Math.ceil((1 - DogskinTry.progress()) * DogskinTry.SECONDS)));
        if (mPage.equals("mic") || DogskinTry.state() == DogskinTry.RECORDING) {
            float db = DogskinTry.meterDb();
            t.put("m", db > 0 ? 0 : Math.round(100 * Math.max(0, Math.min(1, 1 + db / 96f))));
        }
        o.put("try", t);
        String now = text(o);
        mConnTold = o.getInt("conn");
        if (!now.equals(mLast)) {
            mLast = now;
            mWeb.evaluateJavascript("app.got(" + now + ")", null);
        }
        chat();
    }

    private static JSONObject error(HumlaException e) throws JSONException {
        JSONObject o = new JSONObject();
        String kind = "other", words = e == null || e.getMessage() == null ? "" : e.getMessage();
        if (e != null) {
            if (e.getReason() == HumlaException.HumlaDisconnectReason.REJECT && e.getReject() != null) kind = e.getReject().getType().name();
            else if (e.getReason() == HumlaException.HumlaDisconnectReason.USER_REMOVE) kind = e.getUserRemove() != null && e.getUserRemove().getBan() ? "ban" : "kick";
            else if (e.getReason() == HumlaException.HumlaDisconnectReason.CONNECTION_ERROR) kind = "net";
            if (kind.equals("kick") || kind.equals("ban")) words = e.getUserRemove() == null ? "" : e.getUserRemove().getReason();
            else if (e.getCause() != null && e.getCause().getMessage() != null) words += " / " + e.getCause().getMessage();
        }
        return o.put("kind", kind).put("text", words);
    }

    private void room(JSONObject o) throws JSONException {
        IHumlaSession session;
        IUser me;
        IChannel root;
        try {
            session = mService.HumlaSession();
            me = session.getSessionUser();
            root = session.getRootChannel();
        } catch (Exception e) {
            return; // connected, but the list has not come yet
        }
        if (me == null || root == null) return;
        DogskinBridge.Snapshot s = DogskinBridge.snapshot();
        o.put("me", new JSONObject().put("n", shown(me.getName()))
                .put("off", DogskinConfig.micOff || (s == null && me.isSelfMuted())).put("game", DogskinMic.gameOff())
                .put("server", me.isMuted() || me.isSuppressed()).put("deaf", me.isSelfDeafened())
                .put("talk", DogskinBridge.talking() || me.getTalkState() == TalkState.TALKING).put("mode", s == null ? -1 : s.mode));
        o.put("game", s != null ? "ok" : DogskinBridge.status());
        JSONArray list = new JSONArray();
        Map<String, Float> set = DogskinPrefs.people(mPrefs);
        List<IUser> all = new ArrayList<>();
        users(root, all, 0);
        for (IUser u : all) {
            if (u == null || u.getName() == null || u.getSession() == me.getSession()) continue;
            String key = DogskinBridge.norm(u.getName());
            JSONObject p = new JSONObject().put("i", u.getSession()).put("n", shown(u.getName())).put("k", key);
            Float v = set.get(key);
            p.put("v", v == null ? 100 : Math.round(v * 100));
            p.put("t", u.getTalkState() != null && u.getTalkState() != TalkState.PASSIVE);
            p.put("q", u.isSelfMuted() || u.isMuted());
            DogskinBridge.Other w = s == null ? null : s.others.get(key);
            if (s == null) p.put("h", "all");
            else if (w == null) p.put("h", "no");
            else {
                double d = Math.sqrt((w.x - s.x) * (w.x - s.x) + (w.y - s.y) * (w.y - s.y) + (w.z - s.z) * (w.z - s.z));
                p.put("h", w.call ? "call" : w.mode == DogskinBridge.MODE_WORLD ? "world" : w.mode == DogskinBridge.MODE_GROUP ? "group"
                        : w.mode == DogskinBridge.MODE_OFF ? "off" : "near");
                p.put("d", Math.round(d)).put("r", Math.round(w.range));
            }
            list.put(p);
        }
        o.put("users", list);
    }

    private static void users(IChannel c, List<IUser> to, int deep) {
        if (c == null || deep > 8 || to.size() > 200) return;
        List<? extends IUser> here = c.getUsers();
        if (here != null) to.addAll(new ArrayList<>(here));
        List<? extends IChannel> below = c.getSubchannels();
        if (below != null) for (IChannel k : new ArrayList<>(below)) users(k, to, deep + 1);
    }

    private static String shown(String name) {
        return name == null ? "" : name.replace("%20", " ").replace('_', ' ');
    }

    @SuppressWarnings("deprecation")
    private static String plain(String html) {
        return html == null ? "" : Html.fromHtml(html).toString().trim();
    }

    private void chat() throws JSONException {
        List<IChatMessage> log = mService == null ? null : mService.getMessageLog();
        int n = log == null ? 0 : log.size();
        if (n == mChatSent) return;
        mChatSent = n;
        int self = -1;
        try {
            if (mService != null && mService.isConnected()) self = mService.HumlaSession().getSessionId();
        } catch (Exception e) {
            // not in the room any more
        }
        JSONArray a = new JSONArray();
        for (int i = Math.max(0, n - 150); i < n; i++) {
            IChatMessage m = log.get(i);
            JSONObject o = new JSONObject().put("x", plain(m.getBody()));
            if (m instanceof IChatMessage.TextMessage) {
                IMessage t = ((IChatMessage.TextMessage) m).getMessage();
                o.put("n", shown(t.getActorName())).put("me", t.getActor() == self);
            }
            a.put(o);
        }
        js("chat", new JSONObject().put("all", a).put("total", n));
    }

    /** Everything that does not change by itself: settings, servers, certificates. */
    private void init() {
        if (!mReady || mWeb == null) return;
        try {
            JSONObject set = new JSONObject();
            Map<String, ?> all = mPrefs.getAll();
            for (Set<String> keys : Arrays.asList(YES_NO, NUMBERS, TEXTS)) for (String k : keys) if (all.get(k) != null) set.put(k, all.get(k));
            JSONArray servers = new JSONArray(), certs = new JSONArray();
            for (Server s : mDatabase.getServers())
                servers.put(new JSONObject().put("i", s.getId()).put("n", s.getName()).put("a", s.getHost()).put("p", s.getPort() == 0 ? 64738 : s.getPort())
                        .put("u", s.getUsername()).put("w", !TextUtils.isEmpty(s.getPassword())));
            for (DatabaseCertificate c : mDatabase.getCertificates()) certs.put(new JSONObject().put("i", c.getId()).put("n", c.getName()));
            js("init", new JSONObject().put("set", set).put("servers", servers).put("server", mPrefs.getLong(SERVER, -1))
                    .put("certs", certs).put("cert", mSettings.getDefaultCertificate()).put("version", BuildConfig.VERSION_NAME)
                    .put("float", DogskinMicButton.allowed(this)));
        } catch (JSONException | RuntimeException e) {
            Log.w(TAG, "init: " + e);
        }
    }

    // ------------------------------------------------------------------ from the page

    private final class Calls {
        @JavascriptInterface
        public void call(final String name, final String json) {
            mHandler.post(() -> {
                if (isFinishing() || mWeb == null) return;
                try {
                    command(name, new JSONObject(json));
                } catch (Exception e) {
                    Log.w(TAG, name + ": " + e);
                }
            });
        }
    }

    private void command(String name, JSONObject a) throws Exception {
        switch (name) {
            case "ready":
                mReady = true;
                mLast = "";
                mChatSent = -1;
                init();
                sendLink();
                break;
            case "page":
                mPage = a.optString("p");
                break;
            case "set":
                set(a);
                break;
            case "reset": { // back to the values of a new app, only for these keys
                SharedPreferences.Editor e = mPrefs.edit();
                JSONArray keys = a.getJSONArray("keys");
                for (int i = 0; i < keys.length(); i++) {
                    String k = keys.getString(i);
                    if (YES_NO.contains(k) || NUMBERS.contains(k) || TEXTS.contains(k) || k.equals(DogskinPrefs.PEOPLE)) e.remove(k);
                }
                e.apply();
                init();
                break;
            }
            case "person":
                DogskinPrefs.setPerson(mPrefs, a.getString("k"), a.getInt("v"));
                break;
            case "join":
                join(a.getLong("i"), a.getString("n"), a.has("w") ? a.getString("w") : null);
                break;
            case "leave":
                if (mService != null) {
                    hold(false);
                    mUntrusted = null;
                    mService.cancelReconnect();
                    mService.markErrorShown();
                    mService.disconnect();
                }
                break;
            case "seen":
                if (mService != null) mService.markErrorShown();
                break;
            case "trust":
                trust();
                break;
            case "mic":
                mic();
                break;
            case "hold":
                hold(a.getBoolean("on"));
                break;
            case "deaf":
                deaf();
                break;
            case "say":
                chatOut(a.getString("x"));
                break;
            case "try":
                tryOut(a.getString("do"));
                break;
            case "server":
                saveServer(a);
                break;
            case "serverPick":
                mPrefs.edit().putLong(SERVER, a.getLong("i")).apply();
                init();
                break;
            case "serverDelete":
                for (Server s : mDatabase.getServers()) if (s.getId() == a.getLong("i")) mDatabase.removeServer(s);
                init();
                break;
            case "cert":
                mSettings.setDefaultCertificateId(a.getLong("i"));
                init();
                break;
            case "certNew":
                newCertificate(false);
                break;
            case "certDelete": // never the one that is used
                if (a.getLong("i") != mSettings.getDefaultCertificate()) mDatabase.removeCertificate(a.getLong("i"));
                init();
                break;
            case "floatAsk":
                DogskinPrefs.askMicButton(this, true);
                break;
            case "open":
                open(a.getString("p"));
                break;
            case "wipe":
                DogskinPrefs.resetApp(this);
                break;
            case "tick":
                mWeb.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                break;
            default:
                Log.w(TAG, "unknown: " + name);
        }
    }

    private void set(JSONObject a) throws JSONException {
        SharedPreferences.Editor e = mPrefs.edit();
        for (java.util.Iterator<String> i = a.keys(); i.hasNext(); ) {
            String k = i.next();
            if (YES_NO.contains(k)) e.putBoolean(k, a.getBoolean(k));
            else if (NUMBERS.contains(k)) e.putInt(k, a.getInt(k));
            else if (TEXTS.contains(k)) e.putString(k, a.getString(k));
            else Log.w(TAG, "setting refused: " + k);
        }
        e.apply();
    }

    private void open(String page) {
        switch (page) {
            case "contact":
                DogskinPrefs.contact(this);
                break;
            case "old":
                startActivity(new Intent(this, MumlaActivity.class));
                break;
            case "settings":
                startActivity(new Intent(this, SettingsActivity.class));
                break;
            case "certIn":
                startActivity(new Intent(this, CertificateImportActivity.class));
                break;
            case "certOut":
                startActivity(new Intent(this, CertificateExportActivity.class));
                break;
            case "overlay":
                DogskinPrefs.askMicButton(this, true);
                break;
            default:
                Log.w(TAG, "no page " + page);
        }
    }

    // ------------------------------------------------------------------ servers and connecting

    private void saveServer(JSONObject a) throws JSONException {
        long id = a.optLong("i", -1);
        Server s = null;
        for (Server q : mDatabase.getServers()) if (q.getId() == id) s = q;
        String name = a.getString("n"), host = a.getString("a");
        int port = a.getInt("p");
        if (s == null) {
            mDatabase.addServer(new Server(-1, name, host, port, a.optString("u"), a.optString("w")));
            long newest = -1;
            for (Server q : mDatabase.getServers()) newest = Math.max(newest, q.getId());
            mPrefs.edit().putLong(SERVER, newest).apply();
        } else {
            s.setName(name);
            s.setHost(host);
            s.setPort(port);
            if (a.has("w")) s.setPassword(a.getString("w")); // left alone when the field was not touched
            mDatabase.updateServer(s);
        }
        init();
    }

    private void join(long id, String name, String password) {
        if (mService != null && mService.isConnected()) return;
        Server s = null;
        for (Server q : mDatabase.getServers()) if (q.getId() == id) s = q;
        if (s == null) {
            js("failed", new JSONObject());
            return;
        }
        mPrefs.edit().putString(NAME, name).putLong(SERVER, id).apply();
        s.setUsername(name);
        if (password != null) s.setPassword(password);
        mDatabase.updateServer(s);
        mPending = s;
        connect();
    }

    private boolean allowed(String permission) {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressWarnings("deprecation")
    private void connect() {
        if (mPending == null) return;
        if (!allowed(Manifest.permission.RECORD_AUDIO)) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.RECORD_AUDIO}, ASK_MIC_CONNECT);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && !mNotifyAsked && !allowed(Manifest.permission.POST_NOTIFICATIONS)) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFY);
            return;
        }
        Server s = mPending;
        mPending = null;
        mUntrusted = null;
        DogskinTry.forget();
        new ServerConnectTask(this, mDatabase).execute(s);
    }

    @Override
    public void onRequestPermissionsResult(int code, @NonNull String[] what, @NonNull int[] answer) {
        super.onRequestPermissionsResult(code, what, answer);
        boolean yes = answer.length > 0 && answer[0] == PackageManager.PERMISSION_GRANTED;
        if (code == ASK_NOTIFY) {
            mNotifyAsked = true; // without it we connect as well, there is only no message in the bar above
            connect();
        } else if (yes && code == ASK_MIC_CONNECT) {
            connect();
        } else if (yes && code == ASK_MIC_TRY) {
            DogskinTry.record();
        } else if (!yes) {
            mPending = null;
            js("failed", new JSONObject());
            say("ต้องอนุญาตให้ใช้ไมค์ก่อน เปิดได้ที่ ตั้งค่า > แอป > DOGSKIN Voice > สิทธิ์");
        }
    }

    private static String fingerprint(X509Certificate c) throws Exception {
        StringBuilder s = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(c.getEncoded())) s.append(s.length() == 0 ? "" : ":").append(String.format("%02X", b));
        return s.toString();
    }

    /** The user has read whose certificate it is and wants to trust it. */
    private void trust() {
        Server s = mUntrustedServer;
        if (mUntrusted == null || s == null) return;
        try {
            KeyStore store = MumlaTrustStore.getTrustStore(this);
            store.setCertificateEntry(s.getHost(), mUntrusted);
            MumlaTrustStore.saveTrustStore(this, store);
            mUntrusted = null;
            if (mService != null) {
                mService.cancelReconnect();
                mService.markErrorShown();
            }
            mPending = s;
            connect();
        } catch (Exception e) {
            Log.w(TAG, "trust: " + e);
            js("failed", new JSONObject());
            say("บันทึกใบรับรองไม่ได้ ลองใหม่อีกครั้ง");
        }
    }

    // ------------------------------------------------------------------ in the room

    private IHumlaSession session() {
        try {
            return mService != null && mService.isConnected() ? mService.HumlaSession() : null;
        } catch (Exception e) {
            return null;
        }
    }

    private void mic() {
        IHumlaSession h = session();
        IUser me = h == null ? null : h.getSessionUser();
        if (me == null) return;
        boolean muted = DogskinMic.press(me.isSelfMuted());
        h.setSelfMuteDeafState(muted, me.isSelfDeafened() && muted);
    }

    private void deaf() {
        IHumlaSession h = session();
        IUser me = h == null ? null : h.getSessionUser();
        if (me == null) return;
        boolean deaf = !me.isSelfDeafened();
        h.setSelfMuteDeafState(deaf, deaf);
    }

    /** Push to talk: the finger is on the big button. */
    private void hold(boolean on) {
        IHumlaSession h = session();
        if (!on) {
            if (mHolding && h != null) h.setTalkingState(false);
            mHolding = false;
            return;
        }
        if (h == null || mHolding || !Settings.ARRAY_INPUT_METHOD_PTT.equals(mSettings.getInputMethod())) return;
        if (DogskinMic.gameOff()) {
            say("ไมค์ในเกมปิดอยู่ หยิบไมค์ในเกมขึ้นมาก่อน");
            return;
        }
        IUser me = h.getSessionUser();
        if (me != null && (DogskinConfig.micOff || (DogskinBridge.snapshot() == null && me.isSelfMuted()))) mic(); // holding it means: I want to be heard
        mHolding = true;
        h.setTalkingState(true);
    }

    private void chatOut(String words) {
        IHumlaSession h = session();
        if (h == null || h.getSessionChannel() == null || words.trim().isEmpty()) return;
        h.sendChannelTextMessage(h.getSessionChannel().getId(), TextUtils.htmlEncode(words.trim()).replace("\n", "<br/>"), false);
    }

    private void tryOut(String what) {
        switch (what) {
            case "record":
                if (allowed(Manifest.permission.RECORD_AUDIO)) DogskinTry.record();
                else ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.RECORD_AUDIO}, ASK_MIC_TRY);
                break;
            case "play": // the voice that is being tried
            case "playSent": // what is really sent now
                if (DogskinTry.recorded())
                    DogskinTry.play(DogskinPrefs.intPref(mPrefs, Settings.PREF_AMPLITUDE_BOOST, 100) / 100f, what.equals("play"));
                break;
            case "forget":
                DogskinTry.forget();
                break;
            default:
                DogskinTry.stop();
        }
    }
}
