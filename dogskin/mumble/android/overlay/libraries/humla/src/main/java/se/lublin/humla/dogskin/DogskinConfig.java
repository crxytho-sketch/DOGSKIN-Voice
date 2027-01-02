/*
 * DOGSKIN Voice - audio settings shared between the app and the Humla audio engine.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

import android.content.Context;

/** Set by the app from its settings; read by the audio threads. */
public final class DogskinConfig {
    /** 3D: voices come from where the speaker stands (left / right / behind). */
    public static volatile boolean spatial = true;
    /** Turn other apps (the game) down while someone is talking. */
    public static volatile boolean duck = true;
    /** Lift people who speak softly (or have a weak mic) to the level of the others, before distance counts. */
    public static volatile boolean level = true;
    /** Without headphones: the same sound out of the whole phone speaker, no left / right. */
    public static volatile boolean speakerFull = true;
    /** The player's own mic button (floating button, notification, menu): true = nothing leaves this phone. */
    public static volatile boolean micOff = false;
    /** Volume of other people, 0..5 (1 = 100 %). */
    public static volatile float outputGain = 1f;
    /** Take the voices that come out of this phone's speaker back out of the microphone. */
    public static volatile boolean echo = true;
    /** Noise suppression in dB (negative), 0 = off. */
    public static volatile int noiseSuppressDb = -30;
    /** Automatic mic level. */
    public static volatile boolean agc = true;
    /** Cut rumble below ~120 Hz (wind, fans, bumps). */
    public static volatile boolean highPass = true;
    /** Noise gate 0..100 (0 = off): sounds quieter than this never leave the phone. */
    public static volatile int gate = 0;
    /** Port of the DOGSKIN Bridge when the server does not say. */
    public static volatile int defaultBridgePort = 9060;
    /** Application context (for audio focus / ducking). */
    public static volatile Context appContext;

    private DogskinConfig() {
    }
}
