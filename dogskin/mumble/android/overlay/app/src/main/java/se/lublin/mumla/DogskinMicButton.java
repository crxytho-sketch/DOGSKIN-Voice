/*
 * DOGSKIN Voice - a small round mic button that floats over the game while connected.
 * One touch switches the mic off or on at once; drag it wherever it is not in the way. The colour always shows the truth:
 * green = you are heard now, dark = on, red = switched off here, grey = the mic item in the game is off.
 * With "push to talk" chosen in the settings it is the talk button: hold it to speak. There a finger that slides must not stop
 * the voice, so it is moved by touching twice and dragging with the second touch.
 * Below it hangs a smaller button with the picture of the voice we speak with: one touch shows our saved voices, a second one
 * changes to it, while the game goes on. It is only there when voices were saved or pinned in the app.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Typeface;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.preference.PreferenceManager;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import se.lublin.humla.dogskin.DogskinBridge;
import se.lublin.humla.dogskin.DogskinConfig;
import se.lublin.humla.dogskin.DogskinMic;
import se.lublin.humla.dogskin.DogskinVoices;

public final class DogskinMicButton {
    /** What the button needs from the voice service. */
    public interface Host {
        boolean connected();

        boolean muted();

        void toggle();

        /** "Push to talk" is chosen. */
        boolean pushToTalk();

        void talk(boolean on);
    }

    private static final int OFF = 0xE6C62828, READY = 0xCC1B1B1B, TALK = 0xF02E9E3A, GAME_OFF = 0xCC6B6B6B;
    private static final int TICK_MS = 120;

    /** The one of the running voice service, for the app window. */
    private static java.lang.ref.WeakReference<DogskinMicButton> sCurrent = new java.lang.ref.WeakReference<>(null);

    private final Context mContext;
    private final Host mHost;
    private final WindowManager mWindows;
    private final SharedPreferences mPrefs;
    private final Handler mHandler = new Handler(Looper.getMainLooper());
    private final GradientDrawable mCircle = new GradientDrawable();
    private ImageView mView;
    private WindowManager.LayoutParams mParams;
    private int mColor, mIcon;
    private boolean mHolding; // push to talk: the finger is down

    // the voices
    private ImageView mVoice;
    private WindowManager.LayoutParams mVoiceParams;
    private LinearLayout mPanel;
    private String mVoiceShown = "";
    private final SharedPreferences.OnSharedPreferenceChangeListener mVoiceChanged = (p, key) -> {
        if (key != null && key.startsWith("ds_fx")) voices();
    };

    private final Runnable mTick = new Runnable() {
        @Override
        public void run() {
            if (mView == null) return;
            paint();
            mHandler.postDelayed(this, TICK_MS);
        }
    };

    public DogskinMicButton(Context context, Host host) {
        mContext = context;
        mHost = host;
        mWindows = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
        mPrefs = PreferenceManager.getDefaultSharedPreferences(context);
        sCurrent = new java.lang.ref.WeakReference<>(this);
    }

    /** The app is opened again, maybe after "show over other apps" was allowed. */
    public static void refreshCurrent() {
        DogskinMicButton b = sCurrent.get();
        if (b != null) b.refresh();
    }

    public static boolean allowed(Context context) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context);
    }

    /** Its size or see-through setting changed: draw it anew at once. */
    public void restyle() {
        hide();
        refresh();
    }

    /** Shows or hides it, as the settings and the connection want it. Main thread. */
    public void refresh() {
        if (mPrefs.getBoolean(DogskinPrefs.MIC_BUTTON, true) && mHost.connected() && allowed(mContext)) show();
        else hide();
    }

    @SuppressWarnings("deprecation")
    private void show() {
        if (mView != null) return;
        final float dp = mContext.getResources().getDisplayMetrics().density;
        int side = Math.max(36, Math.min(96, DogskinPrefs.intPref(mPrefs, DogskinPrefs.MIC_SIZE, 52)));
        int size = Math.round(side * dp), pad = Math.round(side * 9f / 52f * dp);
        ImageView v = new ImageView(mContext);
        mCircle.setShape(GradientDrawable.OVAL);
        mCircle.setStroke(Math.round(2 * dp), 0x99FFFFFF);
        v.setBackground(mCircle);
        v.setPadding(pad, pad, pad, pad);
        v.setColorFilter(0xFFFFFFFF);
        v.setAlpha(Math.max(20, Math.min(100, DogskinPrefs.intPref(mPrefs, DogskinPrefs.MIC_ALPHA, 100))) / 100f);
        v.setContentDescription("ไมค์");
        mColor = mIcon = 0;
        mParams = new WindowManager.LayoutParams(size, size,
                Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
        mParams.gravity = Gravity.TOP | Gravity.LEFT;
        mParams.x = mPrefs.getInt("ds_mic_button_x", Math.round(12 * dp));
        mParams.y = mPrefs.getInt("ds_mic_button_y", Math.round(120 * dp));
        v.setOnTouchListener(new Touch());
        try {
            mWindows.addView(v, mParams);
        } catch (RuntimeException e) {
            Log.w("DogskinMicButton", "not shown: " + e);
            return;
        }
        mView = v;
        mHandler.post(mTick);
        mPrefs.registerOnSharedPreferenceChangeListener(mVoiceChanged);
        voices();
    }

    public void hide() {
        mHandler.removeCallbacks(mTick);
        stopTalking();
        mPrefs.unregisterOnSharedPreferenceChangeListener(mVoiceChanged);
        closePanel();
        hideVoice();
        if (mView == null) return;
        try {
            mWindows.removeView(mView);
        } catch (RuntimeException e) {
            Log.w("DogskinMicButton", "hide: " + e);
        }
        mView = null;
    }

    private void stopTalking() {
        if (!mHolding) return;
        mHolding = false;
        mHost.talk(false);
    }

    private void paint() {
        if (mView == null) return;
        int color, icon = R.drawable.ic_action_microphone_muted;
        if (DogskinConfig.micOff) color = OFF;
        else if (DogskinMic.gameOff()) color = GAME_OFF;
        else if (mHost.muted() && !mHolding) color = OFF;
        else {
            icon = R.drawable.ic_action_microphone;
            color = DogskinBridge.talking() ? TALK : READY;
        }
        if (color != mColor) mCircle.setColor(mColor = color);
        if (icon != mIcon) mView.setImageResource(mIcon = icon);
    }

    // ------------------------------------------------------------------ the voices

    private int dp(float v) {
        return Math.round(v * mContext.getResources().getDisplayMetrics().density);
    }

    /** Shows, paints or hides the little button, as the saved voices want it. */
    private void voices() {
        if (mView == null) return;
        List<DogskinPrefs.Quick> all = mPrefs.getBoolean(DogskinPrefs.FX_QUICK, true) ? DogskinPrefs.quick(mPrefs) : new ArrayList<>();
        if (all.isEmpty()) {
            closePanel();
            hideVoice();
            return;
        }
        if (mVoice == null) showVoice();
        if (mVoice == null) return;
        int[] now = DogskinPrefs.voiceNow(mPrefs);
        String picture = "mask";
        for (DogskinPrefs.Quick q : all) if (Arrays.equals(q.values, now)) picture = q.picture;
        if (picture.equals("mask")) for (DogskinVoices.Voice v : DogskinVoices.ALL) if (Arrays.equals(v.values, now)) picture = v.id;
        if (!picture.equals(mVoiceShown)) {
            mVoiceShown = picture;
            mVoice.setImageDrawable(picture(picture, mVoiceParams.width));
        }
        if (mPanel != null) { // open while it was changed somewhere else
            closePanel();
            openPanel();
        }
    }

    private WindowManager.LayoutParams window(int w, int h, int more) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(w, h, mParams.type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | more, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.LEFT;
        return p;
    }

    @SuppressWarnings("deprecation")
    private Point screen() {
        Point p = new Point();
        mWindows.getDefaultDisplay().getSize(p);
        return p;
    }

    private void showVoice() {
        int size = Math.max(dp(34), Math.round(mParams.width * 0.72f));
        ImageView v = new ImageView(mContext);
        GradientDrawable back = new GradientDrawable();
        back.setShape(GradientDrawable.OVAL);
        back.setColor(0xE61B1211);
        back.setStroke(dp(2), 0xCCFFD21F);
        v.setBackground(back);
        int pad = Math.round(size * 0.16f);
        v.setPadding(pad, pad, pad, pad);
        v.setAlpha(mView.getAlpha());
        v.setContentDescription("เปลี่ยนเสียง");
        v.setOnTouchListener(new VoiceTouch());
        mVoiceParams = window(size, size, 0);
        placeVoice();
        try {
            mWindows.addView(v, mVoiceParams);
        } catch (RuntimeException e) {
            Log.w("DogskinMicButton", "voice button not shown: " + e);
            return;
        }
        mVoiceShown = "";
        mVoice = v;
    }

    /** Below the mic button, or above it at the lower edge of the screen. */
    private void placeVoice() {
        int gap = dp(6), below = mParams.y + mParams.height + gap;
        mVoiceParams.x = Math.max(0, mParams.x + (mParams.width - mVoiceParams.width) / 2);
        mVoiceParams.y = below + mVoiceParams.height <= screen().y ? below : Math.max(0, mParams.y - gap - mVoiceParams.height);
    }

    private void moveVoice() {
        if (mVoice == null) return;
        placeVoice();
        mWindows.updateViewLayout(mVoice, mVoiceParams);
    }

    private void hideVoice() {
        if (mVoice == null) return;
        remove(mVoice);
        mVoice = null;
    }

    private void remove(View v) {
        try {
            mWindows.removeView(v);
        } catch (RuntimeException e) {
            Log.w("DogskinMicButton", "remove: " + e);
        }
    }

    private void closePanel() {
        if (mPanel == null) return;
        remove(mPanel);
        mPanel = null;
    }

    private void openPanel() {
        closePanel();
        if (mVoice == null) return;
        final List<DogskinPrefs.Quick> all = DogskinPrefs.quick(mPrefs);
        int[] now = DogskinPrefs.voiceNow(mPrefs);
        int cell = dp(76), across = all.size() <= 4 ? Math.max(1, all.size()) : all.size() <= 6 ? 3 : all.size() <= 8 ? 4 : 5, pad = dp(8);
        across = Math.max(1, Math.min(across, (screen().x - 2 * pad) / (cell + dp(6))));
        LinearLayout panel = new LinearLayout(mContext);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(pad, pad, pad, pad);
        panel.setBackground(box(0xF21B0E0D, 20, 0));
        LinearLayout row = null;
        for (int i = 0; i < all.size(); i++) {
            final DogskinPrefs.Quick q = all.get(i);
            if (i % across == 0) {
                row = new LinearLayout(mContext);
                panel.addView(row);
            }
            boolean on = Arrays.equals(q.values, now);
            LinearLayout tile = new LinearLayout(mContext);
            tile.setOrientation(LinearLayout.VERTICAL);
            tile.setGravity(Gravity.CENTER);
            tile.setBackground(on ? box(0xFFA80D13, 14, 0xFFFFD21F) : box(0xFF301614, 14, 0));
            ImageView face = new ImageView(mContext);
            face.setImageDrawable(picture(q.picture, dp(34)));
            tile.addView(face, new LinearLayout.LayoutParams(dp(34), dp(34)));
            TextView name = new TextView(mContext);
            name.setText(q.name);
            name.setTextColor(0xFFF8F1E8);
            name.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 13);
            name.setSingleLine(true);
            name.setEllipsize(TextUtils.TruncateAt.END);
            name.setGravity(Gravity.CENTER);
            name.setPadding(dp(3), dp(3), dp(3), 0);
            tile.addView(name);
            tile.setContentDescription(q.name);
            tile.setOnClickListener(v -> {
                v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                closePanel();
                DogskinPrefs.useVoice(mPrefs, q.values);
                voices();
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(cell, dp(70));
            lp.setMargins(dp(3), dp(3), dp(3), dp(3));
            row.addView(tile, lp);
        }
        panel.setOnTouchListener((v, e) -> {
            if (e.getActionMasked() == MotionEvent.ACTION_OUTSIDE) mHandler.post(this::closeOutside);
            return false;
        });
        int w = across * (cell + dp(6)) + 2 * pad, h = (all.size() + across - 1) / across * dp(76) + 2 * pad;
        WindowManager.LayoutParams p = window(w, h, WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH);
        Point s = screen();
        int right = Math.max(mParams.x + mParams.width, mVoiceParams.x + mVoiceParams.width) + dp(8);
        int left = Math.min(mParams.x, mVoiceParams.x) - dp(8) - w;
        p.x = right + w <= s.x ? right : Math.max(0, left);
        p.y = Math.max(0, Math.min(s.y - h, mParams.y));
        try {
            mWindows.addView(panel, p);
        } catch (RuntimeException e) {
            Log.w("DogskinMicButton", "panel not shown: " + e);
            return;
        }
        mPanel = panel;
    }

    private long mOutsideAt;

    private void closeOutside() {
        if (mPanel == null) return;
        mOutsideAt = android.os.SystemClock.uptimeMillis();
        closePanel();
    }

    private GradientDrawable box(int color, int round, int line) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(round));
        if (line != 0) g.setStroke(dp(2), line);
        return g;
    }

    /** A picture from the app's own folder; a saved set is its figure. */
    private Drawable picture(String name, int size) {
        if (name.length() > 1 && !name.equals("mask")) {
            try (InputStream in = mContext.getAssets().open("dogskin/m/" + name + ".webp")) {
                Bitmap b = BitmapFactory.decodeStream(in);
                if (b != null) return new BitmapDrawable(mContext.getResources(), b);
            } catch (IOException | RuntimeException e) {
                Log.w("DogskinMicButton", "picture " + name + ": " + e);
            }
        }
        Bitmap b = Bitmap.createBitmap(Math.max(1, size), Math.max(1, size), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xFFFFD21F);
        c.drawCircle(size / 2f, size / 2f, size / 2f, p);
        p.setColor(0xFF1A0A00);
        p.setTypeface(Typeface.DEFAULT_BOLD);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(size * 0.62f);
        c.drawText(name.length() == 1 ? name : "♪", size / 2f, size / 2f - (p.ascent() + p.descent()) / 2, p);
        return new BitmapDrawable(mContext.getResources(), b);
    }

    /** One touch opens or closes the voices; dragging moves both buttons. */
    private final class VoiceTouch implements View.OnTouchListener {
        private float mStartX, mStartY;
        private int mFromX, mFromY;
        private boolean mMoved;

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    mStartX = e.getRawX();
                    mStartY = e.getRawY();
                    mFromX = mParams.x;
                    mFromY = mParams.y;
                    mMoved = false;
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    float dx = e.getRawX() - mStartX, dy = e.getRawY() - mStartY;
                    if (!mMoved && Math.hypot(dx, dy) < ViewConfiguration.get(mContext).getScaledTouchSlop()) return true;
                    if (!mMoved) closePanel();
                    mMoved = true;
                    move(mFromX + Math.round(dx), mFromY + Math.round(dy));
                    return true;
                }
                case MotionEvent.ACTION_UP:
                    if (mMoved) {
                        keepPlace();
                        return true;
                    }
                    v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                    // the same touch has just closed it, because it was outside of the panel
                    if (mPanel != null) closePanel();
                    else if (e.getDownTime() > mOutsideAt || mOutsideAt - e.getDownTime() > 1000) openPanel();
                    return true;
                default:
                    return true;
            }
        }
    }

    private void move(int x, int y) {
        mParams.x = Math.max(0, x);
        mParams.y = Math.max(0, y);
        if (mView != null) mWindows.updateViewLayout(mView, mParams);
        moveVoice();
    }

    private void keepPlace() {
        mPrefs.edit().putInt("ds_mic_button_x", mParams.x).putInt("ds_mic_button_y", mParams.y).apply();
    }

    private void gameOffToast() {
        Toast.makeText(mContext, "ไมค์ในเกมปิดอยู่ หยิบไมค์ในเกมขึ้นมาก่อน", Toast.LENGTH_SHORT).show();
    }

    private final class Touch implements View.OnTouchListener {
        private float mStartX, mStartY;
        private int mFromX, mFromY;
        private boolean mMoved, mDrag;
        private long mUpAt;

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    mStartX = e.getRawX();
                    mStartY = e.getRawY();
                    mFromX = mParams.x;
                    mFromY = mParams.y;
                    mMoved = false;
                    if (!mHost.pushToTalk()) {
                        mDrag = true;
                        return true;
                    }
                    mDrag = e.getEventTime() - mUpAt < ViewConfiguration.getDoubleTapTimeout();
                    if (mDrag) return true;
                    v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                    if (DogskinMic.gameOff()) {
                        gameOffToast();
                        return true;
                    }
                    if (DogskinConfig.micOff || (DogskinBridge.snapshot() == null && mHost.muted())) mHost.toggle(); // holding it means: I want to be heard
                    mHolding = true;
                    mHost.talk(true);
                    paint();
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    if (!mDrag) return true;
                    float dx = e.getRawX() - mStartX, dy = e.getRawY() - mStartY;
                    if (!mMoved && Math.hypot(dx, dy) < ViewConfiguration.get(mContext).getScaledTouchSlop()) return true;
                    if (!mMoved) closePanel();
                    mMoved = true;
                    move(mFromX + Math.round(dx), mFromY + Math.round(dy));
                    return true;
                }
                case MotionEvent.ACTION_CANCEL:
                    stopTalking();
                    paint();
                    return true;
                case MotionEvent.ACTION_UP:
                    // only a short touch can begin "twice and drag": speaking again quickly must work
                    mUpAt = mMoved || e.getEventTime() - e.getDownTime() > 220 ? 0 : e.getEventTime();
                    if (mMoved) {
                        keepPlace();
                        return true;
                    }
                    if (mHost.pushToTalk()) {
                        stopTalking();
                        paint();
                        return true;
                    }
                    v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                    if (DogskinMic.gameOff() && !DogskinConfig.micOff) {
                        gameOffToast();
                        return true;
                    }
                    mHost.toggle();
                    paint();
                    return true;
                default:
                    return false;
            }
        }
    }
}
