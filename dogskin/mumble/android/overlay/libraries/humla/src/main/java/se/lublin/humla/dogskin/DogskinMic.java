/*
 * DOGSKIN Voice - the two switches of the microphone: the player's own button and the mic item in the game.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

public final class DogskinMic {
    private DogskinMic() {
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
        return mustMute();
    }
}
