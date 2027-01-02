/*
 * DOGSKIN Voice - a small round mic button that floats over the game while connected.
 * One touch switches the mic off or on at once; drag it wherever it is not in the way. The colour always shows the truth:
 * green = you are heard now, dark = on, red = switched off here, grey = the mic item in the game is off.
 * With "push to talk" chosen in the settings it is the talk button: hold it to speak. There a finger that slides must not stop
 * the voice, so it is moved by touching twice and dragging with the second touch.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.Toast;

import androidx.preference.PreferenceManager;

import se.lublin.humla.dogskin.DogskinBridge;
import se.lublin.humla.dogskin.DogskinConfig;
import se.lublin.humla.dogskin.DogskinMic;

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
    }

    public void hide() {
        mHandler.removeCallbacks(mTick);
        stopTalking();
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
                    mMoved = true;
                    mParams.x = Math.max(0, mFromX + Math.round(dx));
                    mParams.y = Math.max(0, mFromY + Math.round(dy));
                    if (mView != null) mWindows.updateViewLayout(mView, mParams);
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
                        mPrefs.edit().putInt("ds_mic_button_x", mParams.x).putInt("ds_mic_button_y", mParams.y).apply();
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
