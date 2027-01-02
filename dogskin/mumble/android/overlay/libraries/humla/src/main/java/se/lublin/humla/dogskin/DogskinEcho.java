/*
 * DOGSKIN Voice - takes the other players' voices, which come out of this phone's speaker, back out of the microphone.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

/**
 * We know what we play. In every 10 ms we compare that with the microphone, band by band: first how late it arrives
 * (found by itself, 0 - 600 ms), then how loud. What fits is turned down, what does not fit (the player's own voice) stays.
 * With headphones nothing fits, so nothing is changed.
 */
public final class DogskinEcho {
    static final int N = 480, FFT = 1024, HALF = FFT / 2, SLOTS = 256, DELAYS = 60;
    private static final int[] EDGE = edges();
    private static final int B = EDGE.length - 1;
    private static final int B0 = band(300), B1 = band(4500);
    private static final float[] WIN = new float[2 * N], COS = new float[HALF], SIN = new float[HALF];

    static {
        for (int i = 0; i < 2 * N; i++) WIN[i] = (float) Math.sin(Math.PI * (i + 0.5) / (2 * N)); // squares add up to 1
        for (int i = 0; i < HALF; i++) {
            COS[i] = (float) Math.cos(2 * Math.PI * i / FFT);
            SIN[i] = (float) Math.sin(2 * Math.PI * i / FFT);
        }
    }

    // ---- what we play (written by the playback thread, read by the microphone thread) ----
    private static final Object LOCK = new Object();
    private static final float[][] sFar = new float[SLOTS][];
    private static final long[] sFarSlot = new long[SLOTS];
    private static final float[] sHist = new float[2 * N];
    private static int sFill;
    private static long sNext; // number of the 10 ms slot that is being filled
    private static final float[] sFarRe = new float[FFT], sFarIm = new float[FFT];
    private static volatile long sLastFar = -1;

    // ---- microphone ----
    private final float[] mPrev = new float[N], mTail = new float[N];
    private final float[] mRe = new float[FFT], mIm = new float[FFT];
    private final float[] mNear = new float[B], mNearMean = new float[B], mEcho = new float[B], mGain = new float[B];
    private final float[] mLogH = new float[B];
    private final float[] mFarMean = new float[B];
    private final float[] mX = new float[B];
    private final float[] mXY = new float[DELAYS], mXX = new float[DELAYS], mYY = new float[DELAYS];
    private int mDelay = -1;
    private double mClock = -1;
    private boolean mStarted;
    private float mBroad = 1;
    private int mLearned;

    public DogskinEcho() {
        java.util.Arrays.fill(mGain, 1);
        java.util.Arrays.fill(mLogH, -20f);
    }

    private static int[] edges() {
        int[] e = new int[128];
        int n = 0;
        for (double k = 1; k < HALF; k += Math.max(2, k * 0.09)) e[n++] = (int) k;
        e[n++] = HALF + 1;
        return java.util.Arrays.copyOf(e, n);
    }

    private static int band(double hz) {
        int k = (int) (hz * FFT / 48000), b = 0;
        while (b < B - 1 && EDGE[b + 1] <= k) b++;
        return b;
    }

    /** Playback thread: these stereo samples (48 kHz) were just handed to the phone. */
    public static void played(short[] stereo, int frames, long nowMs) {
        synchronized (LOCK) {
            long slot = nowMs / 10;
            if (sNext < slot || sNext > slot + 100) { // silence before this, or the clock jumped
                sNext = slot;
                sFill = 0;
                java.util.Arrays.fill(sHist, 0);
            }
            for (int i = 0; i < frames; i++) {
                sHist[N + sFill++] = (stereo[2 * i] + stereo[2 * i + 1]) * 0.5f;
                if (sFill == N) {
                    for (int k = 0; k < 2 * N; k++) sFarRe[k] = sHist[k] * WIN[k];
                    java.util.Arrays.fill(sFarRe, 2 * N, FFT, 0);
                    java.util.Arrays.fill(sFarIm, 0);
                    fft(sFarRe, sFarIm);
                    int s = (int) (sNext % SLOTS);
                    if (sFar[s] == null) sFar[s] = new float[B];
                    power(sFarRe, sFarIm, sFar[s]);
                    sFarSlot[s] = sNext++;
                    System.arraycopy(sHist, N, sHist, 0, N);
                    sFill = 0;
                }
            }
            sLastFar = sNext;
        }
    }

    /** Microphone thread: 480 samples at 48 kHz in place (10 ms later than they came in). */
    public void process(float[] pcm, long nowMs) {
        double now = nowMs / 10.0;
        if (mClock < 0 || Math.abs(now - mClock - 1) > 12) mClock = now;
        else mClock += 1 + 0.02 * (now - mClock - 1);

        for (int i = 0; i < N; i++) {
            mRe[i] = mPrev[i] * WIN[i];
            mRe[N + i] = pcm[i] * WIN[N + i];
            mPrev[i] = pcm[i];
        }
        java.util.Arrays.fill(mRe, 2 * N, FFT, 0);
        java.util.Arrays.fill(mIm, 0);
        fft(mRe, mIm);
        gains((long) mClock);
        for (int b = 0; b < B; b++) {
            float g = mGain[b] * mBroad;
            if (g >= 0.999f) continue;
            for (int k = EDGE[b]; k < EDGE[b + 1]; k++) {
                mRe[k] *= g;
                mIm[k] *= g;
                if (k < HALF) {
                    mRe[FFT - k] *= g;
                    mIm[FFT - k] *= g;
                }
            }
        }
        // inverse = forward with the sign of the imaginary part turned
        for (int k = 0; k < FFT; k++) mIm[k] = -mIm[k];
        fft(mRe, mIm);
        for (int i = 0; i < N; i++) {
            pcm[i] = mTail[i] + mRe[i] / FFT * WIN[i];
            mTail[i] = mRe[N + i] / FFT * WIN[N + i];
        }
    }

    private void gains(long t) {
        long last = sLastFar;
        boolean any = last >= 0 && t - last < DELAYS + 40;
        power(mRe, mIm, mNear);
        float[] x = mX;
        for (int b = 0; b < B; b++) {
            float l = (float) Math.log(mNear[b] + 3e4f);
            if (!mStarted) mNearMean[b] = l;
            mNearMean[b] += 0.01f * (l - mNearMean[b]);
            x[b] = l - mNearMean[b];
        }
        mStarted = true;
        if (!any) {
            for (int b = 0; b < B; b++) {
                mEcho[b] = 0;
                mGain[b] += 0.3f * (1 - mGain[b]);
            }
            mBroad += 0.3f * (1 - mBroad);
            return;
        }
        float farNow = 0;
        synchronized (LOCK) {
            float[] newest = far(t);
            if (newest != null) for (int b = 0; b < B; b++) mFarMean[b] += 0.01f * ((float) Math.log(newest[b] + 3e4f) - mFarMean[b]);
            // 1. how late does the phone's own sound come back?
            int best = -1;
            float bestC = 0, here = 0;
            for (int d = 0; d < DELAYS; d++) {
                float[] f = far(t - d);
                float xy = 0, xx = 0, yy = 0;
                for (int b = B0; b <= B1; b++) {
                    float y = (f == null ? LOG0 : log(f[b])) - mFarMean[b];
                    xy += x[b] * y;
                    xx += x[b] * x[b];
                    yy += y * y;
                }
                final float a = 0.004f;
                mXY[d] += a * (xy - mXY[d]);
                mXX[d] += a * (xx - mXX[d]);
                mYY[d] += a * (yy - mYY[d]);
                float c = mXY[d] / (float) Math.sqrt(mXX[d] * mYY[d] + 1e-3f);
                if (d == mDelay) here = c;
                if (c > bestC) {
                    bestC = c;
                    best = d;
                }
            }
            if (mLearned < 1000) mLearned++;
            if (mLearned > 30 && bestC > 0.5f && (mDelay < 0 || bestC > here + 0.05f)) {
                if (mDelay < 0 || Math.abs(best - mDelay) > 2) java.util.Arrays.fill(mLogH, -20f);
                mDelay = best;
            } else if (mDelay >= 0 && bestC < 0.12f) {
                mDelay = -1; // headphones in, or the volume turned right down
            }
            // 2. how loud is it there
            for (int b = 0; b < B; b++) mEcho[b] *= 0.66f; // the room rings on a little
            if (mDelay >= 0) {
                for (int d = mDelay - 2; d <= mDelay + 2; d++) {
                    float[] f = far(t - d);
                    if (f == null) continue;
                    for (int b = 0; b < B; b++) if (f[b] > mEcho[b]) mEcho[b] = f[b];
                }
                for (int b = B0; b <= B1; b++) farNow += mEcho[b];
            }
        }
        if (mDelay < 0) {
            for (int b = 0; b < B; b++) mGain[b] += 0.3f * (1 - mGain[b]);
            mBroad += 0.3f * (1 - mBroad);
            return;
        }
        float sumE = 0, sumY = 0;
        boolean loud = farNow > 1e8f;
        for (int b = 0; b < B; b++) {
            float y = mNear[b] + 1;
            if (loud && mEcho[b] > 1e5f) {
                float r = (float) Math.log(y / mEcho[b]);
                if (mLogH[b] < -19f) mLogH[b] = r;
                // follows the middle value: our own voice on top pulls it only slowly
                else mLogH[b] += r > mLogH[b] ? 0.030f : -0.030f;
                if (mLogH[b] > 4f) mLogH[b] = 4f;
            }
            float e = mLogH[b] < -19f ? 0 : (float) Math.exp(mLogH[b]) * mEcho[b] * OVER;
            float g = Math.max(0.01f, 1 - e / y);
            mGain[b] = g < mGain[b] ? g : mGain[b] + 0.5f * (g - mGain[b]);
            if (b >= B0 && b <= B1) {
                sumE += Math.min(e, y);
                sumY += y;
            }
        }
        // 3. nearly all of it is echo: take the rest away too
        float part = sumE / (sumY + 1);
        float broad = part > 0.9f ? 0.05f : part > 0.6f ? 1 - (part - 0.6f) / 0.3f * 0.95f : 1;
        mBroad += (broad < mBroad ? 0.5f : 0.35f) * (broad - mBroad);
    }

    private static final float OVER = 3f;
    private static final float LOG0 = (float) Math.log(3e4f);

    private static float log(float p) {
        return (float) Math.log(p + 3e4f);
    }

    private static float[] far(long slot) {
        if (slot < 0) return null;
        int s = (int) (slot % SLOTS);
        return sFar[s] != null && sFarSlot[s] == slot ? sFar[s] : null;
    }

    /** What we hear right now is mostly the phone itself. */
    boolean mostlyEcho() {
        return mBroad < 0.6f;
    }

    int delayMs() {
        return mDelay * 10;
    }

    private static void power(float[] re, float[] im, float[] out) {
        for (int b = 0; b < B; b++) {
            float p = 0;
            int to = Math.min(EDGE[b + 1], HALF + 1);
            for (int k = EDGE[b]; k < to; k++) p += re[k] * re[k] + im[k] * im[k];
            out[b] = p / (to - EDGE[b]);
        }
    }

    static void fft(float[] re, float[] im) {
        for (int i = 1, j = 0; i < FFT; i++) {
            int bit = FFT >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) {
                float t = re[i];
                re[i] = re[j];
                re[j] = t;
                t = im[i];
                im[i] = im[j];
                im[j] = t;
            }
        }
        for (int len = 2; len <= FFT; len <<= 1) {
            int half = len / 2, step = FFT / len;
            for (int i = 0; i < FFT; i += len) {
                for (int k = 0; k < half; k++) {
                    float c = COS[k * step], s = SIN[k * step];
                    int a = i + k, b = a + half;
                    float xr = re[b] * c + im[b] * s, xi = im[b] * c - re[b] * s;
                    re[b] = re[a] - xr;
                    im[b] = im[a] - xi;
                    re[a] += xr;
                    im[a] += xi;
                }
            }
        }
    }
}
