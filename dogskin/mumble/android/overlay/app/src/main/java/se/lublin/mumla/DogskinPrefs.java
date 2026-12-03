/*
 * DOGSKIN Voice - copies the DOGSKIN settings into the audio engine and resets the app.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.app.ActivityManager;
import android.content.Context;
import android.content.SharedPreferences;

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

    // kept so the listener is not garbage collected
    private static SharedPreferences.OnSharedPreferenceChangeListener sListener;

    private DogskinPrefs() {
    }

    public static void init(Context context) {
        DogskinConfig.appContext = context.getApplicationContext();
        SharedPreferences prefs = PreferenceManager.getDefaultSharedPreferences(context);
        load(prefs);
        sListener = (p, key) -> load(p);
        prefs.registerOnSharedPreferenceChangeListener(sListener);
    }

    public static void load(SharedPreferences p) {
        DogskinConfig.spatial = p.getBoolean(SPATIAL, true);
        DogskinConfig.duck = p.getBoolean(DUCK, true);
        DogskinConfig.outputGain = Math.max(0, Math.min(300, p.getInt(OUTPUT, 100))) / 100f;
        int noise;
        try {
            noise = Integer.parseInt(p.getString(NOISE, "-25"));
        } catch (NumberFormatException e) {
            noise = -25;
        }
        DogskinConfig.noiseSuppressDb = Math.max(-60, Math.min(0, noise));
        DogskinConfig.agc = p.getBoolean(AGC, true);
        DogskinConfig.highPass = p.getBoolean(HIGHPASS, true);
        DogskinConfig.gate = Math.max(0, Math.min(100, p.getInt(GATE, 0)));
    }

    /** Wipes every setting, server and certificate, then closes the app (like a fresh install). */
    public static void resetApp(Context context) {
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am != null) am.clearApplicationUserData();
    }
}
