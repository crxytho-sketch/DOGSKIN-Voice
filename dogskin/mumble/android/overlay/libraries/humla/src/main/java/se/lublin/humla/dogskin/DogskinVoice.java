/*
 * DOGSKIN Voice - cleans the microphone: echo of the phone's own speaker, noise, then an even level.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

/**
 * Runs on every 10 ms of the microphone, also while nobody speaks: the noise is known before the first word.
 * (Speex in the encoder only ever heard the noise while we were already sending.)
 */
public final class DogskinVoice {
    public static final int N = 480, RATE = 48000;

    private DogskinEcho mEcho = new DogskinEcho();
    private final float[] mPcm = new float[N], mDry = new float[N], mDryOld = new float[N];
    private long mNoise;
    private float mExtra = 1, mGain = 1, mLevel, mPeakGain = 1;
    private int mQuiet;

    /** The new cleaning can be used for a microphone of this rate; otherwise Speex does it as before. */
    public static boolean usable(int rate) {
        return rate == RATE && DogskinNoise.OK;
    }

    public synchronized void process(short[] frame, int size) {
        if (size != N) return;
        if (DogskinConfig.light) {
            release();
            return;
        }
        for (int i = 0; i < N; i++) mPcm[i] = frame[i];
        if (DogskinConfig.echo) mEcho.process(mPcm, now());

        int db = DogskinConfig.noiseSuppressDb;
        float speech = 1;
        if (db < 0 || DogskinConfig.agc) {
            if (mNoise == 0) mNoise = DogskinNoise.create();
            System.arraycopy(mDry, 0, mDryOld, 0, N); // RNNoise answers 10 ms late
            System.arraycopy(mPcm, 0, mDry, 0, N);
            speech = DogskinNoise.process(mNoise, mPcm);
            if (db >= 0) {
                System.arraycopy(mDryOld, 0, mPcm, 0, N);
            } else if (db > -45) {
                float a = (float) Math.pow(10, db / 20f);
                for (int i = 0; i < N; i++) mPcm[i] = mPcm[i] * (1 - a) + mDryOld[i] * a;
            } else {
                // strongest: between the words turn down what is left as well. Opens again within one step.
                mQuiet = speech > 0.2f ? 0 : mQuiet + 1;
                float want = mQuiet > 35 ? 0.1f : 1, from = mExtra;
                mExtra = want > from ? want : Math.max(want, from * 0.85f);
                for (int i = 0; i < N; i++) mPcm[i] *= from + (mExtra - from) * i / N;
            }
        }
        if (DogskinConfig.agc) level(DogskinConfig.echo && mEcho.mostlyEcho() ? 0 : speech);
        float check = 0;
        for (int i = 0; i < N; i++) check += mPcm[i];
        if (check != check || mGain != mGain || mPeakGain != mPeakGain) {
            // not a number: start afresh and send this step as it came in, never fall silent for good
            release();
            mEcho = new DogskinEcho();
            java.util.Arrays.fill(mDry, 0);
            mExtra = mGain = mPeakGain = 1;
            mLevel = 0;
            return;
        }
        for (int i = 0; i < N; i++) frame[i] = (short) Math.max(-32768, Math.min(32767, Math.round(mPcm[i])));
    }

    /** Soft voices up (at most 4x), loud ones down; only listens to speech, so pauses are not blown up. */
    private void level(float speech) {
        float sum = 1, peak = 1;
        for (int i = 0; i < N; i++) {
            sum += mPcm[i] * mPcm[i];
            peak = Math.max(peak, Math.abs(mPcm[i]));
        }
        float rms = (float) Math.sqrt(sum / N);
        if (speech > 0.7f && rms > 60) {
            mLevel = mLevel == 0 ? rms : mLevel + (rms > mLevel ? 0.05f : 0.01f) * (rms - mLevel);
            float want = Math.max(0.4f, Math.min(4f, 3600f / mLevel));
            mGain += 0.03f * (want - mGain);
        }
        float from = mPeakGain, to = Math.min(mGain, 29000f / peak);
        if (to > from) to = Math.min(to, from * 1.05f);
        mPeakGain = to;
        // when it has to go down for a loud peak, do it at once
        for (int i = 0; i < N; i++) mPcm[i] *= to < from ? Math.max(to, from + (to - from) * i / 48f) : from + (to - from) * i / N;
    }

    static long now() {
        return System.nanoTime() / 1000000L;
    }

    /** Playback thread: what the phone plays right now. */
    public static void played(short[] stereo, int frames) {
        if (DogskinConfig.echo && !DogskinConfig.light && !DogskinConfig.micOff) DogskinEcho.played(stereo, frames, now());
    }

    public synchronized void release() {
        if (mNoise != 0) DogskinNoise.destroy(mNoise);
        mNoise = 0;
    }
}
