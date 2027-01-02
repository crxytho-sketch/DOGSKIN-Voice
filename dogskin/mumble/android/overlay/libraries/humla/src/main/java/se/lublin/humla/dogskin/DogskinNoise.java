/*
 * DOGSKIN Voice - RNNoise, built from jni/dogskin.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

final class DogskinNoise {
    static final boolean OK;

    static {
        boolean ok = false;
        try {
            System.loadLibrary("jnidogskin");
            ok = true;
        } catch (Throwable t) {
            // the old Speex noise removal is used instead
        }
        OK = ok;
    }

    private DogskinNoise() {
    }

    static native long create();

    /** 480 samples at 48 kHz in place; returns how sure it is that somebody speaks (0..1). */
    static native float process(long state, float[] pcm);

    static native void destroy(long state);
}
