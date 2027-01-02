/*
 * DOGSKIN Voice - everything that happens to our own voice, in order: rumble, echo and noise, gate - then the voice changer.
 * Used while talking, and by "listen to yourself" in the settings, so that both sound the same.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

public final class DogskinMicChain {
    private final int mRate;
    private final DogskinVoice mVoice;
    private final DogskinFx mFx;
    private boolean mFxUsed;
    // high-pass filter (wind / fan rumble) and noise gate
    private float mX1, mX2, mY1, mY2;
    private final float mB0, mB1, mA1, mA2;
    private int mGateHold;

    public DogskinMicChain(int rate) {
        mRate = rate;
        mVoice = DogskinVoice.usable(rate) ? new DogskinVoice() : null;
        mFx = new DogskinFx(rate);
        // RBJ biquad high-pass, 120 Hz, Q 0.707
        double w = 2 * Math.PI * 120.0 / rate, cos = Math.cos(w), alpha = Math.sin(w) / (2 * 0.7071), a0 = 1 + alpha;
        mB0 = (float) ((1 + cos) / 2 / a0);
        mB1 = (float) (-(1 + cos) / a0);
        mA1 = (float) (-2 * cos / a0);
        mA2 = (float) ((1 - alpha) / a0);
    }

    /** False: this phone's microphone needs the old cleaning (Speex) in the encoder. */
    public boolean cleans() {
        return mVoice != null;
    }

    public void clean(short[] frame, int n) {
        if (DogskinConfig.highPass) {
            for (int i = 0; i < n; i++) {
                float x = frame[i], y = mB0 * x + mB1 * mX1 + mB0 * mX2 - mA1 * mY1 - mA2 * mY2;
                mX2 = mX1;
                mX1 = x;
                mY2 = mY1;
                mY1 = y;
                frame[i] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, y));
            }
        }
        // echo of our own speaker, noise, even level - before anything decides whether we are talking
        if (mVoice != null) mVoice.process(frame, n);
        double sum = 0;
        for (int i = 0; i < n; i++) sum += (double) frame[i] * frame[i];
        double rms = Math.sqrt(sum / Math.max(1, n)) / Short.MAX_VALUE;
        int gate = DogskinConfig.gate;
        if (gate > 0) {
            double threshold = Math.pow(10, (-70 + 0.3 * gate) / 20.0); // 1 -> -69.7 dBFS ... 100 -> -40 dBFS, always below a normal voice
            if (rms >= threshold) {
                mGateHold = 20; // stay open ~200 ms after the last loud frame
            } else if (mGateHold > 0) {
                mGateHold--;
            } else {
                java.util.Arrays.fill(frame, 0, n, (short) 0);
                rms = 0;
            }
        }
        DogskinTry.meter((float) rms);
        DogskinTry.feed(frame, n, mRate);
    }

    /** The mic is switched off and nobody looks at the meter: nothing to work out. */
    public void rest() {
        DogskinTry.meter(0);
    }

    /** The voice changer, if it is on. Nothing happens to the sound otherwise. */
    public void change(short[] frame, int n) {
        DogskinFx.Params p = DogskinConfig.fx;
        if (p == null) {
            if (mFxUsed) mFx.reset();
            mFxUsed = false;
            return;
        }
        mFxUsed = true;
        mFx.process(frame, n, p);
    }

    public void release() {
        if (mVoice != null) mVoice.release();
    }
}
