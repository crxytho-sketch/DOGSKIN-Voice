/*
 * DOGSKIN Voice - copies the DOGSKIN settings into the audio engine and resets the app.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import android.widget.Toast;

import com.google.android.material.dialog.MaterialAlertDialogBuilder;

import java.io.PrintWriter;
import java.io.StringWriter;

import androidx.preference.PreferenceManager;

import se.lublin.humla.dogskin.DogskinConfig;

public final class DogskinPrefs {
    public static final String SPATIAL = "ds_spatial";
    public static final String DUCK = "ds_duck";
    public static final String OUTPUT = "ds_output";
    public static final String NOISE = "ds_noise";
    public static final String AGC = "ds_agc";
    public static final String HIGHPASS = "ds_highpass";
    public static final String GATE = "ds_gate";
    public static final String RESET = "ds_reset";
    private static final String CRASH = "ds_last_crash";

    // kept so the listener is not garbage collected
    private static SharedPreferences.OnSharedPreferenceChangeListener sListener;

    private DogskinPrefs() {
    }

    public static void init(Context context) {
        DogskinConfig.appContext = context.getApplicationContext();
        final SharedPreferences prefs = PreferenceManager.getDefaultSharedPreferences(context);
        // If the app crashes, keep the details so the next start can show them (to send to the DOGSKIN team).
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                StringWriter sw = new StringWriter();
                error.printStackTrace(new PrintWriter(sw));
                String text = "DOGSKIN Voice " + BuildConfig.VERSION_NAME + " | Android " + Build.VERSION.RELEASE
                        + " | " + Build.MANUFACTURER + " " + Build.MODEL + " | thread " + thread.getName() + "\n" + sw;
                prefs.edit().putString(CRASH, text.length() > 6000 ? text.substring(0, 6000) : text).commit();
            } catch (Throwable ignored) {
                // nothing more we can do
            }
            if (previous != null) previous.uncaughtException(thread, error);
        });
        load(prefs);
        sListener = (p, key) -> load(p);
        prefs.registerOnSharedPreferenceChangeListener(sListener);
    }

    /** Shows the details of the last crash once (with a copy button). */
    public static void showLastCrash(Activity activity) {
        try {
            final SharedPreferences prefs = PreferenceManager.getDefaultSharedPreferences(activity);
            final String text = prefs.getString(CRASH, null);
            if (text == null) return;
            prefs.edit().remove(CRASH).apply();
            new MaterialAlertDialogBuilder(activity)
                    .setTitle("แอปปิดไปเองรอบที่แล้ว")
                    .setMessage("กด \"คัดลอก\" แล้วส่งข้อความนี้ให้ทีม DOGSKIN จะได้แก้ให้\n\n" + text)
                    .setPositiveButton("คัดลอก", (d, w) -> {
                        ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("DOGSKIN crash", text));
                        Toast.makeText(activity, "คัดลอกแล้ว", Toast.LENGTH_SHORT).show();
                    })
                    .setNegativeButton("ปิด", null)
                    .show();
        } catch (Throwable t) {
            Log.w("DogskinPrefs", "crash dialog: " + t);
        }
    }

    public static void load(SharedPreferences p) {
        try {
            loadUnsafe(p);
        } catch (RuntimeException e) {
            Log.w("DogskinPrefs", "settings: " + e);
        }
    }

    private static void loadUnsafe(SharedPreferences p) {
        DogskinConfig.spatial = p.getBoolean(SPATIAL, true);
        DogskinConfig.duck = p.getBoolean(DUCK, true);
        DogskinConfig.outputGain = Math.max(0, Math.min(300, intPref(p, OUTPUT, 100))) / 100f;
        int noise;
        try {
            noise = Integer.parseInt(p.getString(NOISE, "-25"));
        } catch (NumberFormatException e) {
            noise = -25;
        }
        DogskinConfig.noiseSuppressDb = Math.max(-60, Math.min(0, noise));
        DogskinConfig.agc = p.getBoolean(AGC, true);
        DogskinConfig.highPass = p.getBoolean(HIGHPASS, true);
        DogskinConfig.gate = Math.max(0, Math.min(100, intPref(p, GATE, 0)));
    }

    private static int intPref(SharedPreferences p, String key, int def) {
        Object v = p.getAll().get(key);
        if (v instanceof Integer) return (Integer) v;
        if (v instanceof String) {
            try {
                return Integer.parseInt((String) v);
            } catch (NumberFormatException e) {
                return def;
            }
        }
        return def;
    }

    /** Wipes every setting, server and certificate, then closes the app (like a fresh install). */
    public static void resetApp(Context context) {
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am != null) am.clearApplicationUserData();
    }
}
