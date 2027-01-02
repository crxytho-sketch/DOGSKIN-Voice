/*
 * DOGSKIN Voice - the two switches of the microphone: the player's own button and the mic item in the game.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

public final class DogskinMic {
    private static final String OFF = "ds_mic_off";

    private DogskinMic() {
    }

    /** The player's own button, as it was when the app was last used: an app that was closed or crashed must not open the mic. */
    public static void restore() {
        android.content.SharedPreferences p = prefs();
        if (p != null) DogskinConfig.micOff = p.getBoolean(OFF, false);
    }

    @SuppressWarnings("deprecation")
    private static android.content.SharedPreferences prefs() {
        android.content.Context c = DogskinConfig.appContext;
        return c == null ? null : android.preference.PreferenceManager.getDefaultSharedPreferences(c);
    }

    /** The mic item in the game is put away or switched off. */
    public static boolean gameOff() {
        DogskinBridge.Snapshot s = DogskinBridge.snapshot();
        return s != null && s.mode == DogskinBridge.MODE_OFF;
    }

    /** One of the two is off: whatever else asks for it, we stay muted. */
    public static boolean mustMute() {
        return DogskinConfig.micOff || gameOff();
    }

    /**
     * The player presses a mic button. Off works at once, before the server answers.
     * Returns whether we are muted now (also true when the mic item in the game is off).
     */
    public static boolean press(boolean mutedNow) {
        DogskinConfig.micOff = DogskinBridge.snapshot() == null ? !mutedNow : !DogskinConfig.micOff;
        android.content.SharedPreferences p = prefs();
        if (p != null) p.edit().putBoolean(OFF, DogskinConfig.micOff).apply();
        return mustMute();
    }
}
