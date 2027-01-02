/*
 * DOGSKIN Voice - the pages of the sound settings, drawn without layout files.
 * Everything takes effect at once, also while talking.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Map;
import java.util.TreeMap;

import se.lublin.humla.audio.SpatialMixer;
import se.lublin.humla.dogskin.DogskinBridge;
import se.lublin.humla.dogskin.DogskinFx;
import se.lublin.humla.dogskin.DogskinTry;
import se.lublin.humla.dogskin.DogskinVoices;

public final class DogskinSoundView extends LinearLayout {
    /** What the pages need from the window around them. */
    public interface Host {
        void title(String text);

        /** Asks for the microphone if it is not allowed yet. */
        boolean microphoneAllowed();

        void askMicButton();
    }

    interface Num {
        void set(int value);
    }

    interface Show {
        String text(int value);
    }

    public static final int HEAR = 0, TONE = 1, MIC = 2, CHANGE = 3;
    private static final String[] TITLES = {"เสียงที่ได้ยิน", "โทนเสียง", "ไมค์ของฉัน", "เปลี่ยนเสียง"};
    private static final String[] TABS = {"ได้ยิน", "โทน", "ไมค์", "เปลี่ยนเสียง"};

    private static final int BACK = 0xFF141111, CARD = 0xFF231F1E, LINE = 0xFF5A5250, TEXT = 0xFFF4EFEA, SOFT = 0xFFB5ABA5,
            GOLD = 0xFFE8B84A, RED = 0xFFD23B3E, TRACK = 0xFF4A4342, BUTTON = 0xFF3B3231, GREEN = 0xFF46B95A;

    private final SharedPreferences mPrefs;
    private final Host mHost;
    private final float mDp;
    private final ScrollView mScroll;
    private final LinearLayout mBody;
    private final TextView[] mTabs = new TextView[TABS.length];
    private final Handler mHandler = new Handler(Looper.getMainLooper());
    private int mPage;
    private boolean mResumed;

    // only on some pages
    private Meter mMeter;
    private TextView mRecord, mPlay, mTryText, mVoiceText;
    private int mTryState = DogskinTry.IDLE;
    private boolean mPlayAfter;

    public DogskinSoundView(Context context, SharedPreferences prefs, Host host, int page) {
        super(context);
        mPrefs = prefs;
        mHost = host;
        mPage = page < 0 || page >= TITLES.length ? HEAR : page;
        mDp = context.getResources().getDisplayMetrics().density;
        setOrientation(VERTICAL);
        setBackgroundColor(BACK);

        LinearLayout tabs = new LinearLayout(context);
        tabs.setOrientation(HORIZONTAL);
        tabs.setPadding(dp(10), dp(10), dp(10), dp(4));
        for (int i = 0; i < TABS.length; i++) {
            final int to = i;
            TextView t = text(TABS[i], 15, TEXT, true);
            t.setGravity(Gravity.CENTER);
            t.setSingleLine(true);
            t.setPadding(dp(2), dp(10), dp(2), dp(10));
            t.setOnClickListener(v -> open(to));
            LayoutParams lp = new LayoutParams(0, LayoutParams.WRAP_CONTENT, i == CHANGE ? 1.5f : 1f);
            lp.setMargins(dp(3), 0, dp(3), 0);
            tabs.addView(t, lp);
            mTabs[i] = t;
        }
        addView(tabs, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        mScroll = new ScrollView(context);
        mBody = new LinearLayout(context);
        mBody.setOrientation(VERTICAL);
        mBody.setPadding(dp(12), dp(4), dp(12), dp(28));
        mScroll.addView(mBody, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        addView(mScroll, new LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f));
        build();
    }

    public int page() {
        return mPage;
    }

    public String title() {
        return TITLES[mPage];
    }

    public void resume() {
        mResumed = true;
        mHandler.removeCallbacks(mTick);
        mHandler.post(mTick);
    }

    public void pause() {
        mResumed = false;
        mPlayAfter = false;
        mHandler.removeCallbacks(mTick);
        DogskinTry.forget();
        showTry();
    }

    private void open(int page) {
        if (page == mPage) return;
        DogskinTry.stop();
        mPlayAfter = false;
        mPage = page;
        build();
        mScroll.scrollTo(0, 0);
        mHost.title(title());
    }

    /** Draws the page again and stays where the finger was. */
    private void build() {
        mMeter = null;
        mRecord = mPlay = mTryText = mVoiceText = null;
        mBody.removeAllViews();
        for (int i = 0; i < mTabs.length; i++) mTabs[i].setBackground(round(i == mPage ? RED : CARD, 12, 0));
        if (mPage == TONE) tone();
        else if (mPage == MIC) mic();
        else if (mPage == CHANGE) change();
        else hear();
        mTryState = -1;
        showTry();
    }

    // ------------------------------------------------------------------ 1. what I hear

    /** output, bass, speech, treble, width, 3D, lift soft voices, full speaker */
    private static final String[] MODE_NAMES = {"ปกติ", "ลำโพงมือถือ", "หูฟัง", "เสียงชัด", "กลางคืน"};
    private static final int[][] MODES = {
            {100, 0, 0, 0, 100, 1, 1, 1},
            {200, -4, 4, 1, 100, 1, 1, 1},
            {100, 1, 0, 1, 115, 1, 1, 0},
            {130, -4, 6, 3, 100, 1, 1, 1},
            {60, -6, 2, -2, 80, 1, 1, 1}};
    private static final String[] MODE_KEYS = {DogskinPrefs.OUTPUT, DogskinPrefs.BASS, DogskinPrefs.SPEECH, DogskinPrefs.TREBLE,
            DogskinPrefs.WIDTH, DogskinPrefs.SPATIAL, DogskinPrefs.LEVEL, DogskinPrefs.SPEAKER};

    private int mode() {
        for (int m = 0; m < MODES.length; m++) {
            boolean same = true;
            for (int i = 0; i < MODE_KEYS.length; i++) {
                int now = i >= 5 ? (mPrefs.getBoolean(MODE_KEYS[i], true) ? 1 : 0) : num(MODE_KEYS[i], MODES[0][i]);
                same &= now == MODES[m][i];
            }
            if (same) return m;
        }
        return -1;
    }

    private void hear() {
        LinearLayout c = card("โหมดสำเร็จรูป");
        chips(c, MODE_NAMES, mode(), m -> {
            SharedPreferences.Editor e = mPrefs.edit();
            for (int i = 0; i < MODE_KEYS.length; i++) {
                if (i >= 5) e.putBoolean(MODE_KEYS[i], MODES[m][i] == 1);
                else e.putInt(MODE_KEYS[i], MODES[m][i]);
            }
            e.apply();
            build();
        });
        note(c, "เปลี่ยนความดัง โทนเสียง และ 3D ให้ทีเดียว แล้วปรับเองต่อได้");

        c = card("ความดัง");
        prefSlider(c, "ทุกคน", DogskinPrefs.OUTPUT, 0, 500, 100, v -> v + "%");
        prefSlider(c, "คนใกล้ๆ", DogskinPrefs.VOL_NEAR, 0, 300, 100, v -> v + "%");
        prefSlider(c, "ไมค์โลก", DogskinPrefs.VOL_WORLD, 0, 300, 100, v -> v + "%");
        prefSlider(c, "ไมค์กลุ่ม", DogskinPrefs.VOL_GROUP, 0, 300, 100, v -> v + "%");
        prefSlider(c, "ผลึก", DogskinPrefs.VOL_CALL, 0, 300, 100, v -> v + "%");

        c = card("ตัวช่วย");
        prefToggle(c, "ช่วยคนพูดเบา", "คนที่ไมค์เบาจะดังขึ้นเท่าคนอื่นเอง", DogskinPrefs.LEVEL, true, null);
        prefToggle(c, "ลดเสียงเกมตอนมีคนพูด", "เสียงเพื่อนจะไม่จมเสียงเกม", DogskinPrefs.DUCK, true, null);
        prefToggle(c, "เต็มลำโพงเมื่อไม่ใส่หูฟัง", "ใช้ลำโพงมือถือแล้วเสียงไม่ติดอยู่ข้างเดียว", DogskinPrefs.SPEAKER, true, null);

        defaults(DogskinPrefs.OUTPUT, DogskinPrefs.VOL_NEAR, DogskinPrefs.VOL_WORLD, DogskinPrefs.VOL_GROUP, DogskinPrefs.VOL_CALL,
                DogskinPrefs.LEVEL, DogskinPrefs.DUCK, DogskinPrefs.SPEAKER);
    }

    // ------------------------------------------------------------------ 2. tone

    private void tone() {
        LinearLayout c = card("ปรับโทนเสียงเพื่อน");
        prefSlider(c, "ทุ้ม", DogskinPrefs.BASS, -12, 12, 0, DogskinSoundView::signed);
        prefSlider(c, "เสียงพูด", DogskinPrefs.SPEECH, -12, 12, 0, DogskinSoundView::signed);
        prefSlider(c, "แหลม", DogskinPrefs.TREBLE, -12, 12, 0, DogskinSoundView::signed);
        note(c, "ฟังไม่ชัด ลองเพิ่มเสียงพูด เสียงบาดหู ลองลดแหลม");

        c = card("ซ้าย - ขวา");
        prefToggle(c, "เสียง 3D", "ได้ยินจากทิศที่เพื่อนยืนอยู่ ใส่หูฟังชัดสุด", DogskinPrefs.SPATIAL, true, null);
        prefSlider(c, "ความกว้างของเสียง 3D", DogskinPrefs.WIDTH, 0, 130, 100, v -> v + "%");
        prefSlider(c, "สมดุลซ้ายขวา", DogskinPrefs.BALANCE, -100, 100, 0,
                v -> Math.abs(v) < 4 ? "กลาง" : v < 0 ? "ซ้าย " + -v : "ขวา " + v);

        c = card("ทีละคน");
        Map<String, Float> set = DogskinPrefs.people(mPrefs);
        TreeMap<String, String> who = new TreeMap<>(SpatialMixer.heard());
        for (String n : set.keySet()) if (!who.containsKey(n)) who.put(n, n);
        DogskinBridge.Snapshot s = DogskinBridge.snapshot();
        if (s != null) for (String n : s.others.keySet()) if (!who.containsKey(n)) who.put(n, n);
        if (who.isEmpty()) {
            note(c, "ยังไม่มีใคร พอได้ยินเสียงเพื่อนแล้วกลับมาหน้านี้ ชื่อเขาจะขึ้นให้ปรับ");
        } else {
            for (Map.Entry<String, String> e : who.entrySet()) {
                Float now = set.get(e.getKey());
                slider(c, e.getValue(), 0, 300, now == null ? 100 : Math.round(now * 100), v -> v == 0 ? "ปิดเสียง" : v + "%",
                        v -> DogskinPrefs.setPerson(mPrefs, e.getKey(), v), false);
            }
            note(c, "มีผลเฉพาะเครื่องนี้ 0% = ไม่ได้ยินคนนั้น");
        }

        defaults(DogskinPrefs.BASS, DogskinPrefs.SPEECH, DogskinPrefs.TREBLE, DogskinPrefs.SPATIAL, DogskinPrefs.WIDTH,
                DogskinPrefs.BALANCE, DogskinPrefs.PEOPLE);
    }

    // ------------------------------------------------------------------ 3. my microphone

    private static final String[] TALK_NAMES = {"พูดแล้วเปิดเอง", "กดเพื่อพูด", "เปิดตลอด"};
    private static final String[] TALK = {"voiceActivity", "ptt", "continuous"};
    private static final String[] NOISE_NAMES = {"ปิด", "เบา", "ปานกลาง", "แรง", "แรงมาก"};
    private static final String[] NOISE = {"0", "-15", "-25", "-35", "-45"};

    private void mic() {
        LinearLayout c = card("ความดังไมค์");
        slider(c, "ความแรงไมค์", 0, 200, num(Settings.PREF_AMPLITUDE_BOOST, 100), v -> v + "%",
                v -> mPrefs.edit().putInt(Settings.PREF_AMPLITUDE_BOOST, v).apply(), true);
        c.addView(text("ระดับเสียงตอนนี้", 16, TEXT, false));
        mMeter = new Meter(getContext());
        LayoutParams lp = new LayoutParams(LayoutParams.MATCH_PARENT, dp(16));
        lp.setMargins(0, dp(8), 0, dp(4));
        c.addView(mMeter, lp);
        note(c, "แถบขยับตอนอยู่ในห้องเสียง หรือตอนกดลองฟัง ขีดขาว = ดังเกินนี้ไมค์ถึงเปิด");
        tryButtons(c);

        final int talk = index(TALK, mPrefs.getString(Settings.PREF_INPUT_METHOD, TALK[0]), 0);
        c = card("วิธีพูด");
        chips(c, TALK_NAMES, talk, i -> {
            mPrefs.edit().putString(Settings.PREF_INPUT_METHOD, TALK[i]).apply();
            build();
        });
        if (talk == 0) {
            slider(c, "ดังแค่ไหนไมค์ถึงเปิด", 0, 100, num(Settings.PREF_THRESHOLD, 50), v -> String.valueOf(v),
                    v -> mPrefs.edit().putInt(Settings.PREF_THRESHOLD, v).apply(), true);
            note(c, "คำแรกหาย ให้ลดลง ไมค์เปิดเองตอนไม่ได้พูด ให้เพิ่มขึ้น");
        } else if (talk == 1) {
            note(c, "กดปุ่มไมค์ลอยค้างไว้แล้วพูด ปล่อยแล้วหยุด");
        } else {
            note(c, "ส่งเสียงตลอดเวลา กินเน็ตกว่า และเพื่อนได้ยินเสียงรอบตัวเรา");
        }

        c = card("ทำให้เสียงสะอาด");
        slider(c, "ตัดเสียงรบกวน", 0, 4, index(NOISE, mPrefs.getString(DogskinPrefs.NOISE, NOISE[2]), 2), v -> NOISE_NAMES[v],
                v -> mPrefs.edit().putString(DogskinPrefs.NOISE, NOISE[v]).apply(), false);
        prefToggle(c, "ตัดเสียงสะท้อนจากลำโพง", "เพื่อนจะไม่ได้ยินเสียงตัวเองย้อนกลับ", DogskinPrefs.ECHO, true, null);
        prefToggle(c, "ปรับระดับไมค์อัตโนมัติ", "พูดเบาก็ดังขึ้น พูดดังก็ไม่แตก", DogskinPrefs.AGC, true, null);
        prefToggle(c, "ตัดเสียงลมและพัดลม", "ตัดเสียงทุ้ม เสียงกระแทกโต๊ะ", DogskinPrefs.HIGHPASS, true, null);
        prefSlider(c, "ประตูเสียง", DogskinPrefs.GATE, 0, 100, 0, v -> v == 0 ? "ปิด" : String.valueOf(v));
        note(c, "ประตูเสียง: เสียงที่เบากว่านี้ไม่ถูกส่งออกไป ถ้าเพื่อนไม่ได้ยินเรา ให้ลดลง");

        c = card("ปุ่มไมค์ลอย");
        prefToggle(c, "แสดงปุ่มลอยบนเกม", "แตะเพื่อปิด/เปิดไมค์ ลากไปวางตรงไหนก็ได้", DogskinPrefs.MIC_BUTTON, true, on -> {
            if (on == 1) mHost.askMicButton();
        });
        prefSlider(c, "ขนาด", DogskinPrefs.MIC_SIZE, 36, 96, 52, v -> String.valueOf(v));
        prefSlider(c, "ความชัด", DogskinPrefs.MIC_ALPHA, 20, 100, 100, v -> v + "%");

        defaults(Settings.PREF_AMPLITUDE_BOOST, Settings.PREF_INPUT_METHOD, Settings.PREF_THRESHOLD, DogskinPrefs.NOISE, DogskinPrefs.ECHO,
                DogskinPrefs.AGC, DogskinPrefs.HIGHPASS, DogskinPrefs.GATE, DogskinPrefs.MIC_BUTTON, DogskinPrefs.MIC_SIZE, DogskinPrefs.MIC_ALPHA);
    }

    // ------------------------------------------------------------------ 4. voice changer

    private static final String[] BANDS = {"ไม่มี", "วิทยุ", "โทรศัพท์", "ใต้น้ำ", "โทรโข่ง"};

    private void change() {
        final int[] fx = DogskinPrefs.fx(mPrefs, DogskinPrefs.FX);
        int chosen = -1;
        final String[] names = new String[DogskinVoices.ALL.length];
        for (int i = 0; i < names.length; i++) {
            names[i] = DogskinVoices.ALL[i].name;
            if (java.util.Arrays.equals(fx, DogskinVoices.ALL[i].values)) chosen = i;
        }

        LinearLayout c = card("เลือกเสียง");
        prefToggle(c, "ใช้ตอนคุยจริง", "เปิดไว้ เพื่อนจะได้ยินเสียงที่เลือก", DogskinPrefs.FX_ON, false, on -> showVoice());
        mVoiceText = text("", 14, SOFT, false);
        mVoiceText.setPadding(0, 0, 0, dp(8));
        c.addView(mVoiceText);
        chips(c, names, chosen, i -> use(DogskinVoices.ALL[i].values));

        c = card("ลองฟังเสียงตัวเอง");
        tryButtons(c);
        note(c, "อัดครั้งเดียวแล้วแตะเสียงอื่นฟังต่อได้เลย ตอนลองเพื่อนจะไม่ได้ยิน เสียงที่อัดไม่ถูกเก็บไว้");

        c = card("ปรับโทนเอง");
        fxSlider(c, fx, "เสียงสูง - ต่ำ", DogskinFx.PITCH, v -> v == 0 ? "เดิม" : (v > 0 ? "+" : "") + (v % 2 == 0 ? String.valueOf(v / 2) : String.valueOf(v / 2f)));
        fxSlider(c, fx, "ขนาดตัว", DogskinFx.SIZE, v -> v == 0 ? "เดิม" : v > 0 ? "ใหญ่ " + v : "เล็ก " + -v);
        note(c, "เสียงสูง-ต่ำ คือโน้ตของเสียง ขนาดตัว คือเสียงเหมือนคนตัวเล็กหรือตัวใหญ่ ปรับสองอันคู่กันจะเป็นธรรมชาติที่สุด");

        c = card("เอฟเฟกต์");
        fxSlider(c, fx, "หุ่นยนต์", DogskinFx.ROBOT, DogskinSoundView::amount);
        fxSlider(c, fx, "กระซิบ", DogskinFx.WHISPER, DogskinSoundView::amount);
        fxSlider(c, fx, "เสียงสั่น", DogskinFx.VIBRATO, DogskinSoundView::amount);
        fxSlider(c, fx, "หลายคนพร้อมกัน", DogskinFx.CHORUS, DogskinSoundView::amount);
        fxSlider(c, fx, "เสียงโลหะ", DogskinFx.RING, DogskinSoundView::amount);
        fxSlider(c, fx, "ความถี่เสียงโลหะ", DogskinFx.RING_HZ, v -> v + " Hz");
        fxSlider(c, fx, "เสียงแตก", DogskinFx.DRIVE, DogskinSoundView::amount);
        fxSlider(c, fx, "เกมเก่า", DogskinFx.CRUSH, DogskinSoundView::amount);
        fxSlider(c, fx, "เสียงก้อง (Echo)", DogskinFx.ECHO, DogskinSoundView::amount);
        fxSlider(c, fx, "เสียงก้องห่างกัน", DogskinFx.ECHO_MS, v -> v + " ms");
        fxSlider(c, fx, "ห้องใหญ่ (Reverb)", DogskinFx.HALL, DogskinSoundView::amount);
        c.addView(text("เสียงเหมือนผ่าน", 16, TEXT, false));
        chips(c, BANDS, fx[DogskinFx.BAND], i -> {
            int[] now = DogskinPrefs.fx(mPrefs, DogskinPrefs.FX);
            now[DogskinFx.BAND] = i;
            use(now);
        });
        fxSlider(c, fx, "ความดัง", DogskinFx.LEVEL, v -> v + "%");

        c = card("ชุดของฉัน");
        for (int i = 0; i < DogskinPrefs.FX_MY.length; i++) {
            final String key = DogskinPrefs.FX_MY[i];
            final boolean saved = mPrefs.contains(key);
            final int nr = i + 1;
            LinearLayout row = new LinearLayout(getContext());
            row.setOrientation(HORIZONTAL);
            TextView use = button(saved ? "ใช้ชุด " + nr : "ชุด " + nr + " ว่าง", () -> {
                if (saved) use(DogskinPrefs.fx(mPrefs, key));
                else toast("ยังไม่ได้บันทึกชุดนี้");
            });
            use.setAlpha(saved ? 1 : 0.5f);
            TextView save = button("บันทึกลงชุด " + nr, () -> {
                mPrefs.edit().putString(key, DogskinPrefs.join(DogskinPrefs.fx(mPrefs, DogskinPrefs.FX))).apply();
                toast("บันทึกเสียงนี้ลงชุด " + nr + " แล้ว");
                build();
            });
            LayoutParams a = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f), b = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f);
            a.setMargins(0, dp(4), dp(4), dp(4));
            b.setMargins(dp(4), dp(4), 0, dp(4));
            row.addView(use, a);
            row.addView(save, b);
            c.addView(row);
        }
        note(c, "ปรับจนชอบแล้วกดบันทึก คราวหน้ากดใช้ได้เลย");
        showVoice();

        defaults(DogskinPrefs.FX, DogskinPrefs.FX_ON);
    }

    /** A voice was chosen: use it, and let it be heard if something is recorded. */
    private void use(int[] values) {
        boolean plain = java.util.Arrays.equals(values, DogskinFx.NONE);
        mPrefs.edit().putString(DogskinPrefs.FX, DogskinPrefs.join(values)).putBoolean(DogskinPrefs.FX_ON, !plain).apply();
        build();
        if (DogskinTry.state() != DogskinTry.RECORDING && DogskinTry.recorded()) play();
    }

    private void showVoice() {
        if (mVoiceText == null) return;
        int[] fx = DogskinPrefs.fx(mPrefs, DogskinPrefs.FX);
        String name = "ปรับเอง";
        for (DogskinVoices.Voice v : DogskinVoices.ALL) if (java.util.Arrays.equals(fx, v.values)) name = v.name;
        boolean on = mPrefs.getBoolean(DogskinPrefs.FX_ON, false) && !java.util.Arrays.equals(fx, DogskinFx.NONE);
        mVoiceText.setText(on ? "ตอนนี้เพื่อนได้ยิน: " + name : "ตอนนี้เพื่อนได้ยินเสียงเดิมของเรา");
        mVoiceText.setTextColor(on ? GOLD : SOFT);
    }

    private void fxSlider(LinearLayout card, int[] fx, String label, final int which, Show show) {
        slider(card, label, DogskinFx.MIN[which], DogskinFx.MAX[which], fx[which], show, v -> {
            int[] now = DogskinPrefs.fx(mPrefs, DogskinPrefs.FX);
            boolean was = java.util.Arrays.equals(now, DogskinFx.NONE);
            if (now[which] == v) return;
            now[which] = v;
            SharedPreferences.Editor e = mPrefs.edit().putString(DogskinPrefs.FX, DogskinPrefs.join(now));
            if (was) e.putBoolean(DogskinPrefs.FX_ON, true);
            e.apply();
            if (was) refreshSwitch();
            showVoice();
        }, false);
    }

    private Switch mFxSwitch;

    private void refreshSwitch() {
        if (mFxSwitch != null) mFxSwitch.setChecked(mPrefs.getBoolean(DogskinPrefs.FX_ON, false));
    }

    private static String amount(int v) {
        return v == 0 ? "ปิด" : v + "%";
    }

    private static String signed(int v) {
        return v > 0 ? "+" + v : String.valueOf(v);
    }

    // ------------------------------------------------------------------ listen to yourself

    private void tryButtons(LinearLayout card) {
        mRecord = button("", () -> {
            if (DogskinTry.state() == DogskinTry.RECORDING) {
                DogskinTry.stop();
                mPlayAfter = false;
                if (DogskinTry.recorded()) play();
            } else {
                if (!mHost.microphoneAllowed()) {
                    toast("อนุญาตให้ใช้ไมค์ก่อน แล้วกดอีกครั้ง");
                    return;
                }
                DogskinTry.record();
                mPlayAfter = true;
            }
            showTry();
        });
        mPlay = button("", () -> {
            if (DogskinTry.state() == DogskinTry.PLAYING) DogskinTry.stop();
            else if (DogskinTry.recorded()) play();
            else toast("กดอัดเสียงก่อน");
            showTry();
        });
        LinearLayout row = new LinearLayout(getContext());
        row.setOrientation(HORIZONTAL);
        LayoutParams a = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f), b = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f);
        a.setMargins(0, dp(6), dp(4), dp(4));
        b.setMargins(dp(4), dp(6), 0, dp(4));
        row.addView(mRecord, a);
        row.addView(mPlay, b);
        card.addView(row);
        mTryText = text("", 14, SOFT, false);
        mTryText.setPadding(0, dp(4), 0, dp(4));
        card.addView(mTryText);
    }

    private void play() {
        // on the microphone page as it is sent now, on the voice page the voice that is being tried
        DogskinTry.play(num(Settings.PREF_AMPLITUDE_BOOST, 100) / 100f, mPage == CHANGE);
        showTry();
    }

    private void showTry() {
        int state = DogskinTry.state();
        if (mTryState == DogskinTry.RECORDING && state == DogskinTry.IDLE && mPlayAfter && mResumed) {
            mPlayAfter = false;
            if (DogskinTry.recorded()) {
                mTryState = state;
                play();
                return;
            }
            toast("ไม่ได้ยินเสียงจากไมค์ ลองใหม่อีกครั้ง");
        }
        if (mRecord == null) return;
        if (state == DogskinTry.RECORDING) {
            int left = Math.max(1, (int) Math.ceil((1 - DogskinTry.progress()) * DogskinTry.SECONDS));
            mTryText.setText("กำลังอัด พูดได้เลย เหลือ " + left + " วินาที");
        }
        if (state == mTryState) return;
        mTryState = state;
        mRecord.setText(state == DogskinTry.RECORDING ? "■ พอแล้ว" : DogskinTry.recorded() ? "● อัดใหม่" : "● อัด 5 วินาที");
        mRecord.setBackground(round(state == DogskinTry.RECORDING ? RED : BUTTON, 12, 0));
        mPlay.setText(state == DogskinTry.PLAYING ? "■ หยุด" : "▶ ฟัง");
        mPlay.setBackground(round(state == DogskinTry.PLAYING ? RED : BUTTON, 12, 0));
        mPlay.setAlpha(state == DogskinTry.PLAYING || (state == DogskinTry.IDLE && DogskinTry.recorded()) ? 1 : 0.5f);
        if (state == DogskinTry.PLAYING) mTryText.setText("กำลังเล่นเสียงที่เพื่อนจะได้ยิน");
        if (state == DogskinTry.IDLE) mTryText.setText(DogskinTry.recorded() ? "แตะฟังอีกครั้ง หรืออัดใหม่" : "กดอัด แล้วพูดอะไรก็ได้ จะเล่นกลับให้ฟังเอง");
    }

    private final Runnable mTick = new Runnable() {
        @Override
        public void run() {
            if (!mResumed) return;
            showTry();
            if (mMeter != null) mMeter.set(DogskinTry.meterDb(), index(TALK, mPrefs.getString(Settings.PREF_INPUT_METHOD, TALK[0]), 0) == 0
                    ? num(Settings.PREF_THRESHOLD, 50) / 100f : -1);
            mHandler.postDelayed(this, 60);
        }
    };

    // ------------------------------------------------------------------ parts

    private int dp(float v) {
        return Math.round(v * mDp);
    }

    private int num(String key, int def) {
        return DogskinPrefs.intPref(mPrefs, key, def);
    }

    private static int index(String[] all, String what, int def) {
        for (int i = 0; i < all.length; i++) if (all[i].equals(what)) return i;
        return def;
    }

    private void toast(String text) {
        Toast.makeText(getContext(), text, Toast.LENGTH_SHORT).show();
    }

    private TextView text(String s, int size, int color, boolean bold) {
        TextView t = new TextView(getContext());
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private GradientDrawable round(int color, int radius, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radius));
        if (stroke != 0) g.setStroke(dp(1.5f), stroke);
        return g;
    }

    private LinearLayout card(String title) {
        LinearLayout c = new LinearLayout(getContext());
        c.setOrientation(VERTICAL);
        c.setBackground(round(CARD, 14, 0));
        c.setPadding(dp(16), dp(14), dp(16), dp(12));
        TextView t = text(title, 16, GOLD, true);
        t.setPadding(0, 0, 0, dp(8));
        c.addView(t);
        LayoutParams lp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, dp(6), 0, dp(6));
        mBody.addView(c, lp);
        return c;
    }

    private void note(LinearLayout card, String s) {
        TextView t = text(s, 13, SOFT, false);
        t.setPadding(0, dp(4), 0, dp(4));
        card.addView(t);
    }

    private TextView button(String s, final Runnable click) {
        TextView t = text(s, 16, TEXT, false);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(8), dp(13), dp(8), dp(13));
        t.setBackground(round(BUTTON, 12, 0));
        t.setOnClickListener(v -> click.run());
        return t;
    }

    private void chips(LinearLayout card, String[] names, int chosen, final Num click) {
        Flow f = new Flow(getContext(), dp(8));
        for (int i = 0; i < names.length; i++) {
            final int at = i;
            TextView t = text(names[i], 15, TEXT, i == chosen);
            t.setPadding(dp(14), dp(9), dp(14), dp(9));
            t.setBackground(i == chosen ? round(RED, 20, 0) : round(CARD, 20, LINE));
            t.setOnClickListener(v -> click.set(at));
            f.addView(t);
        }
        LayoutParams lp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, dp(4), 0, dp(8));
        card.addView(f, lp);
    }

    private void prefSlider(LinearLayout card, String label, final String key, int min, int max, int def, Show show) {
        slider(card, label, min, max, num(key, def), show, v -> mPrefs.edit().putInt(key, v).apply(), false);
    }

    /** @param late tell only when the finger is lifted (things that make the sound start again) */
    private void slider(LinearLayout card, String label, final int min, final int max, int value, final Show show, final Num set, final boolean late) {
        value = Math.max(min, Math.min(max, value));
        LinearLayout row = new LinearLayout(getContext());
        row.setOrientation(HORIZONTAL);
        row.addView(text(label, 16, TEXT, false), new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));
        final TextView now = text(show.text(value), 16, GOLD, true);
        row.addView(now, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        row.setPadding(0, dp(4), 0, 0);
        card.addView(row);
        SeekBar bar = new SeekBar(getContext());
        bar.setMax(max - min);
        bar.setProgress(value - min);
        bar.setProgressTintList(ColorStateList.valueOf(RED));
        bar.setProgressBackgroundTintList(ColorStateList.valueOf(TRACK));
        bar.setThumbTintList(ColorStateList.valueOf(0xFFFFFFFF));
        bar.setPadding(dp(14), dp(8), dp(14), dp(10));
        bar.setContentDescription(label);
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            private long mTold;
            private boolean mOpen;

            @Override
            public void onProgressChanged(SeekBar b, int progress, boolean byFinger) {
                now.setText(show.text(progress + min));
                if (!byFinger) return;
                long t = System.currentTimeMillis();
                // not for every dot the finger passes
                if (late || t - mTold < 80) {
                    mOpen = true;
                    if (!b.isPressed()) tell(b); // moved with keys or a screen reader: there is no finger to lift
                    return;
                }
                tell(b);
                mTold = t;
            }

            private void tell(SeekBar b) {
                mOpen = false;
                set.set(b.getProgress() + min);
            }

            @Override
            public void onStartTrackingTouch(SeekBar b) {
            }

            @Override
            public void onStopTrackingTouch(SeekBar b) {
                if (mOpen) tell(b);
            }
        });
        card.addView(bar, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
    }

    private void prefToggle(LinearLayout card, String label, String sub, final String key, boolean def, final Num also) {
        LinearLayout row = new LinearLayout(getContext());
        row.setOrientation(HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, dp(6), 0, dp(6));
        LinearLayout words = new LinearLayout(getContext());
        words.setOrientation(VERTICAL);
        words.addView(text(label, 16, TEXT, false));
        words.addView(text(sub, 13, SOFT, false));
        row.addView(words, new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));
        final Switch s = new Switch(getContext());
        s.setChecked(mPrefs.getBoolean(key, def));
        if (Build.VERSION.SDK_INT >= 23) {
            int[][] states = {{android.R.attr.state_checked}, {}};
            s.setThumbTintList(new ColorStateList(states, new int[]{0xFFFFFFFF, 0xFFCFC7C2}));
            s.setTrackTintList(new ColorStateList(states, new int[]{RED, TRACK}));
        }
        s.setContentDescription(label);
        s.setOnCheckedChangeListener((v, on) -> {
            if (mPrefs.getBoolean(key, def) != on) mPrefs.edit().putBoolean(key, on).apply();
            if (also != null) also.set(on ? 1 : 0);
        });
        row.addView(s, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        words.setOnClickListener(v -> s.setChecked(!s.isChecked()));
        if (key.equals(DogskinPrefs.FX_ON)) mFxSwitch = s;
        card.addView(row);
    }

    private void defaults(final String... keys) {
        TextView t = button("คืนค่าเริ่มต้นของหน้านี้", () -> {
            SharedPreferences.Editor e = mPrefs.edit();
            for (String k : keys) e.remove(k);
            e.apply();
            build();
            toast("คืนค่าเริ่มต้นแล้ว");
        });
        t.setTextColor(SOFT);
        LayoutParams lp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, dp(10), 0, dp(6));
        mBody.addView(t, lp);
    }

    /** Puts its children in lines, as many in each as fit. */
    private static final class Flow extends ViewGroup {
        private final int mGap;

        Flow(Context context, int gap) {
            super(context);
            mGap = gap;
        }

        @Override
        protected void onMeasure(int widthSpec, int heightSpec) {
            int width = MeasureSpec.getMode(widthSpec) == MeasureSpec.UNSPECIFIED ? Integer.MAX_VALUE / 2 : MeasureSpec.getSize(widthSpec);
            int x = 0, y = 0, line = 0, widest = 0;
            for (int i = 0; i < getChildCount(); i++) {
                View c = getChildAt(i);
                c.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
                int w = c.getMeasuredWidth();
                if (x > 0 && x + w > width) {
                    x = 0;
                    y += line + mGap;
                    line = 0;
                }
                x += w + mGap;
                widest = Math.max(widest, x - mGap);
                line = Math.max(line, c.getMeasuredHeight());
            }
            setMeasuredDimension(MeasureSpec.getMode(widthSpec) == MeasureSpec.EXACTLY ? width : Math.min(widest, width), y + line);
        }

        @Override
        protected void onLayout(boolean changed, int l, int t, int r, int b) {
            int width = r - l, x = 0, y = 0, line = 0;
            for (int i = 0; i < getChildCount(); i++) {
                View c = getChildAt(i);
                int w = c.getMeasuredWidth(), h = c.getMeasuredHeight();
                if (x > 0 && x + w > width) {
                    x = 0;
                    y += line + mGap;
                    line = 0;
                }
                c.layout(x, y, x + w, y + h);
                x += w + mGap;
                line = Math.max(line, h);
            }
        }
    }

    /** How loud the microphone is, on the same scale as the setting that opens it. */
    private static final class Meter extends View {
        private final Paint mPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF mRect = new RectF();
        private float mLevel, mMark = -1;

        Meter(Context context) {
            super(context);
        }

        void set(float db, float mark) {
            float level = db > 0 ? 0 : Math.max(0, Math.min(1, 1 + db / 96f));
            if (Math.abs(level - mLevel) < 0.002f && mark == mMark) return;
            mLevel = level;
            mMark = mark;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float w = getWidth(), h = getHeight(), r = h / 2;
            mPaint.setColor(TRACK);
            mRect.set(0, 0, w, h);
            canvas.drawRoundRect(mRect, r, r, mPaint);
            if (mLevel > 0.02f) {
                mPaint.setColor(mMark < 0 || mLevel >= mMark ? GREEN : GOLD);
                mRect.set(0, 0, Math.max(h, w * mLevel), h);
                canvas.drawRoundRect(mRect, r, r, mPaint);
            }
            if (mMark >= 0) {
                mPaint.setColor(0xFFFFFFFF);
                float x = Math.max(h / 8, Math.min(w - h / 8, w * mMark));
                canvas.drawRect(x - h / 8, 0, x + h / 8, h, mPaint);
            }
        }
    }
}
