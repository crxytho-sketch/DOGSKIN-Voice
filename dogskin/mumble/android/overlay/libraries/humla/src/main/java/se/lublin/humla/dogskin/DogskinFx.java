/*
 * DOGSKIN Voice - voice changer for our own microphone.
 *
 * Pitch and the size of the voice are changed apart from each other (PSOLA: the voice is cut into pieces as long as one
 * swing of the vocal cords, and the pieces are laid out closer together, further apart, or stretched), so a low voice can
 * become a high one without sounding like a tape that runs too fast - or exactly like that, if wanted. Then come the
 * effects: metal, old game, radio, chorus, echo, hall.
 *
 * Plain Java without Android, runs on the 10 ms steps of the microphone. With pitch work on, the voice leaves 40 ms later.
 *
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

import java.util.Arrays;

public final class DogskinFx {
    public static final int PITCH = 0, SIZE = 1, ROBOT = 2, WHISPER = 3, VIBRATO = 4, RING = 5, RING_HZ = 6, DRIVE = 7, CRUSH = 8,
            BAND = 9, CHORUS = 10, ECHO = 11, ECHO_MS = 12, HALL = 13, LEVEL = 14, COUNT = 15;
    /** Lowest, highest and neutral value of each. Pitch counts in half semitones. */
    public static final int[] MIN = {-24, -100, 0, 0, 0, 0, 20, 0, 0, 0, 0, 0, 80, 0, 50};
    public static final int[] MAX = {24, 100, 100, 100, 100, 100, 400, 100, 100, 4, 100, 100, 600, 100, 200};
    public static final int[] NONE = {0, 0, 0, 0, 0, 0, 60, 0, 0, 0, 0, 0, 250, 0, 100};

    /** What to do, never changed once made. */
    public static final class Params {
        final int[] v = new int[COUNT];

        public Params(int[] values) {
            for (int i = 0; i < COUNT; i++) v[i] = Math.max(MIN[i], Math.min(MAX[i], i < values.length ? values[i] : NONE[i]));
        }

        boolean voice() {
            return v[PITCH] != 0 || v[SIZE] != 0 || v[ROBOT] != 0 || v[WHISPER] != 0 || v[VIBRATO] != 0;
        }

        /** How many steps of 10 ms the echo still rings after the last word. */
        public int tail() {
            int ms = 0;
            if (v[ECHO] > 0) ms = v[ECHO_MS] * 3;
            if (v[HALL] > 0) ms = Math.max(ms, 300 + v[HALL] * 6);
            if (v[CHORUS] > 0) ms += 60;
            if (voice()) ms += 50;
            return Math.min(90, ms / 10);
        }
    }

    private static final int RING_SIZE = 8192, MASK = RING_SIZE - 1;
    private final int mRate;

    // voice
    private final float[] mIn = new float[RING_SIZE], mOut = new float[RING_SIZE];
    private long mNow = RING_SIZE;
    private double mNext;
    private double mFrom;
    private boolean mWasVoiced;
    private final int mDelay, mLongest, mShortest, mNoisePeriod;
    private static final int TRACK = 16;
    private final float[] mPeriods = new float[TRACK];
    private final long[] mPeriodAt = new long[TRACK];
    private int mTrack;
    private float mLast;
    private final float[] mLow;
    private final float[] mLowA = new float[3];
    private final int mStep, mLowMax, mLowMin, mLowWindow;
    private double mWhisperNext;
    private float mPowerIn, mPowerOut, mMatch = 1;
    private double mVibrato;
    private int mSeed = 12345;
    private boolean mVoiceOn;

    // effects
    private double mRingPhase, mWobble, mChorusPhase;
    private float mHold, mHoldAt, mHiss;
    private int mBandKind = -1;
    private final Biquad[] mBand = {new Biquad(), new Biquad(), new Biquad(), new Biquad()};
    private final float[] mChorusLine, mEchoLine;
    private int mChorusPos, mEchoPos;
    private float mEchoLow;
    private final float[][] mComb = new float[4][], mPass = new float[2][];
    private final int[] mCombPos = new int[4], mPassPos = new int[2];
    private final float[] mCombLow = new float[4];
    private final float[] mSmooth = new float[COUNT];
    private boolean mFresh = true;
    private float[] mPcm = new float[0];

    public DogskinFx(int rate) {
        mRate = rate;
        mLongest = rate / 75;
        mShortest = rate / 500;
        mNoisePeriod = rate / 200;
        mDelay = mLongest * 3;
        mStep = Math.max(1, rate / 8000);
        int low = rate / mStep;
        mLowMax = low / 75 + 1;
        mLowMin = low / 500;
        mLowWindow = low / 40;
        mLow = new float[mLowWindow + mLowMax + 2];
        mNext = mNow;
        mWhisperNext = mNow;
        mFrom = mNow - mDelay;
        mChorusLine = new float[rate / 12];
        mEchoLine = new float[rate * 62 / 100];
        int[] c = {1557, 1617, 1491, 1422}, p = {225, 556};
        for (int i = 0; i < 4; i++) mComb[i] = new float[(int) (c[i] * (long) rate / 44100)];
        for (int i = 0; i < 2; i++) mPass[i] = new float[(int) (p[i] * (long) rate / 44100)];
    }

    /** Changes one step of the microphone in place. */
    public void process(short[] frame, int n, Params p) {
        if (n <= 0 || n > RING_SIZE / 8) return;
        if (mPcm.length < n) mPcm = new float[n];
        float[] x = mPcm;
        for (int i = 0; i < n; i++) x[i] = frame[i] / 32768f;
        for (int i = 0; i < COUNT; i++) {
            if (mFresh) mSmooth[i] = p.v[i];
            else mSmooth[i] += 0.35f * (p.v[i] - mSmooth[i]);
            if (Math.abs(mSmooth[i] - p.v[i]) < 0.02f) mSmooth[i] = p.v[i];
        }
        mFresh = false;
        voice(x, n, p.voice());
        float before = power(x, n);
        effects(x, n, p);
        // whatever the effects do, it stays about as loud as the voice was
        if (before > 1e-5f) {
            mFxIn += 0.06f * (before - mFxIn);
            mFxOut += 0.06f * (power(x, n) - mFxOut);
        }
        float want = mFxOut < 1e-8f ? 1 : Math.max(0.25f, Math.min(1.8f, (float) Math.sqrt(mFxIn / mFxOut))), from = mFxGain;
        if (Math.abs(want - 1) < 0.02f) want = 1;
        mFxGain += 0.15f * (want - mFxGain);
        if (Math.abs(mFxGain - 1) < 0.001f) mFxGain = 1;
        for (int i = 0; i < n; i++) x[i] *= from + (mFxGain - from) * i / n;
        float bad = 0;
        for (int i = 0; i < n; i++) bad += x[i];
        if (bad != bad || bad - bad != 0) {
            reset(); // not a number: start afresh, this step goes out unchanged
            return;
        }
        float level = mSmooth[LEVEL] / 100f;
        for (int i = 0; i < n; i++) frame[i] = (short) (soft(x[i] * level) * 32767f);
    }

    private float mFxIn, mFxOut, mFxGain = 1;

    private static float power(float[] x, int n) {
        float sum = 0;
        for (int i = 0; i < n; i++) sum += x[i] * x[i];
        return sum / n;
    }

    public void reset() {
        mFxIn = mFxOut = 0;
        mFxGain = 1;
        Arrays.fill(mIn, 0);
        Arrays.fill(mOut, 0);
        Arrays.fill(mPeriods, 0);
        Arrays.fill(mChorusLine, 0);
        Arrays.fill(mEchoLine, 0);
        for (float[] a : mComb) Arrays.fill(a, 0);
        for (float[] a : mPass) Arrays.fill(a, 0);
        Arrays.fill(mCombLow, 0);
        Arrays.fill(mLowA, 0);
        for (Biquad b : mBand) b.clear();
        mNext = mWhisperNext = mNow;
        mFrom = mNow - mDelay;
        mWasVoiced = false;
        mPowerIn = mPowerOut = mLast = mHold = mEchoLow = mHiss = 0;
        mMatch = 1;
        mFresh = true;
    }

    /** Straight up to 0.7, then bends and never passes 1. */
    private static float soft(float x) {
        float a = Math.abs(x);
        if (a <= 0.7f) return x;
        float y = 0.7f + 0.3f * (float) Math.tanh((a - 0.7f) / 0.3f);
        return x < 0 ? -y : y;
    }

    private float random() { // -1..1
        mSeed = mSeed * 1664525 + 1013904223;
        return mSeed / 2147483648f;
    }

    // ------------------------------------------------------------------ pitch and size

    private void voice(float[] x, int n, boolean want) {
        // always written, so that switching on finds the last words already there
        for (int i = 0; i < n; i++) mIn[(int) (mNow + i) & MASK] = x[i];
        mNow += n;
        if (!want && !mVoiceOn) return;
        boolean turn = want != mVoiceOn;
        if (turn && want) {
            Arrays.fill(mOut, 0);
            mNext = mWhisperNext = mNow - n;
            mWasVoiced = false;
            mPowerIn = mPowerOut = 0;
            mMatch = 1;
            Arrays.fill(mPeriods, 0);
        }
        findPeriod();
        if (turn && want) {
            // the first grains fade in by themselves; the dry voice fades out meanwhile
            grains();
            for (int i = 0; i < n; i++) x[i] = x[i] * (1 - (i + 1f) / n) + take(mNow - n + i) * (i + 1f) / n;
            mVoiceOn = true;
            return;
        }
        grains();
        float sumIn = 0, sumOut = 0;
        for (int i = 0; i < n; i++) {
            float d = mIn[(int) (mNow - n + i - mDelay) & MASK], o = mOut[(int) (mNow - n + i) & MASK];
            sumIn += d * d;
            sumOut += o * o;
        }
        // as loud as it was before
        mPowerIn += 0.25f * (sumIn / n - mPowerIn);
        mPowerOut += 0.25f * (sumOut / n - mPowerOut);
        float want2 = mPowerOut < 1e-9f ? 1 : (float) Math.sqrt(mPowerIn / mPowerOut);
        want2 = Math.max(0.5f, Math.min(2.5f, want2));
        float from = mMatch, step = (want2 - from) * 0.4f / n;
        for (int i = 0; i < n; i++) {
            float o = take(mNow - n + i) * (from + step * i);
            x[i] = turn ? o * (1 - (i + 1f) / n) + x[i] * (i + 1f) / n : o;
        }
        mMatch = from + step * n;
        if (turn) mVoiceOn = false;
    }

    private float take(long at) {
        int k = (int) at & MASK;
        float o = mOut[k];
        mOut[k] = 0;
        return o;
    }

    /** How long is one swing of the vocal cords right now? 0 = no tone (s, f, a breath, silence). */
    private void findPeriod() {
        int need = mLow.length;
        // what is needed, one in mStep, with the highest part taken away
        long start = mNow - (long) need * mStep;
        float a = 1 - (float) Math.exp(-2 * Math.PI * 900 / mRate), l1 = 0, l2 = 0;
        int k = 0;
        for (int i = -40; i < need * mStep; i++) {
            l1 += a * (mIn[(int) (start + i) & MASK] - l1);
            l2 += a * (l1 - l2);
            if (i >= 0 && i % mStep == 0) mLow[k++] = l2;
        }
        int w = mLowWindow;
        double e0 = 0, best = 0;
        for (int i = 0; i < w; i++) e0 += mLow[i] * mLow[i];
        float found = 0;
        if (e0 / w > 1e-7) {
            double el = 0;
            double[] score = mScore.length >= mLowMax + 2 ? mScore : (mScore = new double[mLowMax + 2]);
            for (int i = 0; i < w; i++) el += mLow[i + mLowMin - 1] * mLow[i + mLowMin - 1];
            for (int lag = mLowMin - 1; lag <= mLowMax; lag++) {
                double c = 0;
                for (int i = 0; i < w; i++) c += mLow[i] * mLow[i + lag];
                score[lag] = 2 * c / (e0 + el + 1e-12);
                el += mLow[w + lag] * mLow[w + lag] - mLow[lag] * mLow[lag];
                if (lag >= mLowMin && lag < mLowMax && score[lag] > best) best = score[lag];
            }
            if (best > 0.5) {
                // the first hill that is nearly as high as the highest: otherwise it jumps down an octave
                for (int lag = mLowMin; lag < mLowMax; lag++) {
                    if (score[lag] >= 0.86 * best && score[lag] >= score[lag - 1] && score[lag] >= score[lag + 1]) {
                        double b = score[lag - 1], m = score[lag], d = score[lag + 1], bend = b - 2 * m + d;
                        found = (float) (lag + (Math.abs(bend) < 1e-9 ? 0 : 0.5 * (b - d) / bend)) * mStep;
                        break;
                    }
                }
            }
        }
        if (found > 0) found = Math.max(mShortest, Math.min(mLongest, found));
        mTrack = (mTrack + 1) % TRACK;
        mPeriods[mTrack] = found;
        mPeriodAt[mTrack] = mNow - (long) need * mStep / 2;
    }

    private double[] mScore = new double[0];

    private float periodAt(double at) {
        float best = 0;
        double near = Double.MAX_VALUE;
        for (int i = 0; i < TRACK; i++) {
            double d = Math.abs(mPeriodAt[i] - at);
            if (d < near) {
                near = d;
                best = mPeriods[i];
            }
        }
        return best;
    }

    private void grains() {
        float whisper = mSmooth[WHISPER] / 100f;
        double size = Math.pow(2, -mSmooth[SIZE] / 100.0 * 0.58); // >1 = small head, <1 = giant
        double pitch = Math.pow(2, mSmooth[PITCH] / 24.0);
        // grains further out than this cannot be heard yet
        if (whisper < 0.999f) {
            while (true) {
                double center = mNext - mDelay;
                float t = periodAt(center);
                boolean voiced = t > 0;
                if (!voiced) t = mNoisePeriod;
                double half = t / size;
                if (mNext - half >= mNow) break;
                double from = center;
                if (voiced) {
                    if (mWasVoiced && Math.abs(center - mFrom) < 4 * mLongest) {
                        from = mFrom + Math.rint((center - mFrom) / t) * t;
                        if (from != mFrom) from = align(mFrom, from, t);
                    } else {
                        from = loudest(center, t);
                    }
                }
                from = Math.min(from, mNow - t - 2);
                double space = t;
                if (voiced) {
                    double wob = mSmooth[VIBRATO] > 0 ? Math.pow(2, mSmooth[VIBRATO] / 100.0 * 1.6 / 12 * Math.sin(mVibrato)) : 1;
                    space = t / (pitch * wob);
                    float robot = mSmooth[ROBOT] / 100f;
                    if (robot > 0) space = Math.exp(Math.log(space) * (1 - robot) + Math.log(mRate / (115.0 * pitch)) * robot);
                }
                space = Math.max(mRate / 1200.0, space);
                float gain = (float) Math.sqrt(Math.min(1, space / half)) * (1 - whisper);
                grain(mNext, from, half, size, gain);
                mWasVoiced = voiced;
                mFrom = from;
                mVibrato += 2 * Math.PI * 5.5 * space / mRate;
                if (mVibrato > 2 * Math.PI) mVibrato -= 2 * Math.PI;
                mNext += space;
            }
        } else {
            mNext = mNow;
            mWasVoiced = false;
        }
        if (whisper > 0) {
            double half = mRate * 0.004;
            while (mWhisperNext - half / size < mNow) {
                double from = Math.min(mWhisperNext - mDelay + random() * mRate * 0.006, mNow - half - 2);
                grain(mWhisperNext, from, half / size, size, (random() < 0 ? -0.5f : 0.5f) * whisper);
                mWhisperNext += mRate * (0.0013 + 0.0007 * random());
            }
        } else {
            mWhisperNext = mNow;
        }
    }

    /** One piece of the voice around `from`, stretched, laid around `to`. */
    private void grain(double to, double from, double half, double size, float gain) {
        long a = Math.max((long) Math.ceil(to - half), mNow - RING_SIZE / 8), b = (long) Math.floor(to + half);
        double turn = Math.PI / half;
        for (long k = a; k <= b; k++) {
            double j = k - to, s = from + j * size;
            long i = (long) Math.floor(s);
            float f = (float) (s - i);
            float y0 = mIn[(int) (i - 1) & MASK], y1 = mIn[(int) i & MASK], y2 = mIn[(int) (i + 1) & MASK], y3 = mIn[(int) (i + 2) & MASK];
            float c1 = 0.5f * (y2 - y0), c2 = y0 - 2.5f * y1 + 2f * y2 - 0.5f * y3, c3 = 0.5f * (y3 - y0) + 1.5f * (y1 - y2);
            float v = ((c3 * f + c2) * f + c1) * f + y1;
            mOut[(int) k & MASK] += gain * v * (float) (0.5 + 0.5 * Math.cos(turn * j));
        }
    }

    /** Moves `to` a little, so that the wave around it lies like the one around `from`. */
    private double align(double from, double to, float t) {
        int reach = Math.max(2, (int) (t * 0.14f)), half = (int) (t * 0.5f), best = 0;
        long a = Math.round(from), b = Math.round(to);
        double top = -1e9;
        for (int o = -reach; o <= reach; o += 2) {
            double c = 0, e = 1e-9;
            for (int i = -half; i <= half; i += 4) {
                float u = mIn[(int) (a + i) & MASK], v = mIn[(int) (b + o + i) & MASK];
                c += u * v;
                e += v * v;
            }
            double s = c / Math.sqrt(e) * (1 - 0.1 * Math.abs(o) / reach);
            if (s > top) {
                top = s;
                best = o;
            }
        }
        return b + best;
    }

    /** The middle of the first piece lies on the strongest point of a swing. */
    private double loudest(double at, float t) {
        long m = Math.round(at), best = m;
        float top = -1, low = 0;
        int half = (int) (t / 2);
        for (int i = -half - 32; i <= half; i++) {
            low += 0.15f * (mIn[(int) (m + i) & MASK] - low);
            if (i >= -half && Math.abs(low) > top) {
                top = Math.abs(low);
                best = m + i;
            }
        }
        return best;
    }

    // ------------------------------------------------------------------ effects

    private void effects(float[] x, int n, Params p) {
        float ring = mSmooth[RING] / 100f, crush = mSmooth[CRUSH] / 100f, drive = mSmooth[DRIVE] / 100f;
        if (ring > 0) {
            double step = 2 * Math.PI * mSmooth[RING_HZ] / mRate;
            for (int i = 0; i < n; i++) {
                x[i] = x[i] * (1 - ring) + 1.35f * ring * x[i] * (float) Math.sin(mRingPhase);
                mRingPhase += step;
            }
            mRingPhase %= 2 * Math.PI;
        }
        if (crush > 0) {
            float every = 1 + crush * mRate / 48000f * 15, steps = (float) Math.pow(2, 8 - 4.5 * crush);
            for (int i = 0; i < n; i++) {
                mHoldAt += 1;
                if (mHoldAt >= every) {
                    mHoldAt -= every;
                    mHold = Math.round(x[i] * steps) / steps;
                }
                x[i] += Math.min(1, crush * 4) * (mHold - x[i]);
            }
        }
        if (drive > 0) {
            float k = 1 + 14 * drive, back = 1 / (1 + 4.5f * drive);
            for (int i = 0; i < n; i++) x[i] = (float) Math.tanh(x[i] * k) * back + x[i] * (1 - drive) * 0.3f;
        }
        band(x, n, p.v[BAND]);
        chorus(x, n, mSmooth[CHORUS] / 100f);
        echo(x, n, mSmooth[ECHO] / 100f, mSmooth[ECHO_MS]);
        hall(x, n, mSmooth[HALL] / 100f);
    }

    /** 0 none, 1 walkie-talkie, 2 telephone, 3 under water, 4 megaphone. */
    private void band(float[] x, int n, int kind) {
        if (kind != mBandKind) {
            mBandKind = kind;
            for (Biquad b : mBand) b.clear();
            if (kind == 1) set(450, 450, 2700, 2700);
            if (kind == 2) set(300, 300, 3400, 3400);
            if (kind == 3) set(60, 0, 620, 620);
            if (kind == 4) set(550, 550, 4200, 0);
            if (kind == 4) mBand[3].peak(1700, 9, 1.2f, mRate);
        }
        if (kind == 0) return;
        float sum = 0;
        for (int i = 0; i < n; i++) sum += Math.abs(x[i]);
        // the radio hisses only while somebody speaks into it
        float hiss = kind == 1 && sum / n > 0.004f ? 0.006f : 0, step = (hiss - mHiss) / n;
        double wob = 2 * Math.PI * 1.7 / mRate;
        for (int i = 0; i < n; i++) {
            float v = x[i];
            if (kind == 1 || kind == 4) v = (float) Math.tanh(v * (kind == 1 ? 5 : 6)) * 0.45f;
            if (kind == 1) v += random() * (mHiss + step * i);
            for (Biquad b : mBand) v = b.next(v);
            if (kind == 3) {
                v *= 1.5f + 0.5f * (float) Math.sin(mWobble);
                mWobble += wob;
            }
            x[i] = v;
        }
        mHiss = hiss;
        mWobble %= 2 * Math.PI;
    }

    private void set(float high1, float high2, float low1, float low2) {
        mBand[0].highPass(high1, mRate);
        mBand[1].highPass(high2, mRate);
        mBand[2].lowPass(low1, mRate);
        mBand[3].lowPass(low2, mRate);
    }

    /** Several people at once: three copies, each a little late and a little out of tune. */
    private void chorus(float[] x, int n, float much) {
        int size = mChorusLine.length;
        if (much <= 0) {
            if (mChorusPos >= 0) Arrays.fill(mChorusLine, 0);
            mChorusPos = -1;
            return;
        }
        if (mChorusPos < 0) mChorusPos = 0;
        double step = 2 * Math.PI * 0.9 / mRate;
        for (int i = 0; i < n; i++) {
            mChorusLine[mChorusPos] = x[i];
            float sum = 0;
            for (int k = 0; k < 3; k++) {
                double late = mRate * (0.017 + 0.013 * k + 0.0045 * Math.sin(mChorusPhase * (1 + 0.37 * k) + 2.1 * k));
                double at = mChorusPos - late;
                if (at < 0) at += size;
                int j = (int) at;
                float f = (float) (at - j);
                sum += mChorusLine[j % size] * (1 - f) + mChorusLine[(j + 1) % size] * f;
            }
            x[i] = (x[i] + 0.75f * much * sum) / (1 + 0.8f * much);
            mChorusPhase += step;
            if (++mChorusPos >= size) mChorusPos = 0;
        }
        if (mChorusPhase > 2 * Math.PI * 100) mChorusPhase -= 2 * Math.PI * 100;
    }

    private void echo(float[] x, int n, float much, float ms) {
        int size = mEchoLine.length;
        if (much <= 0) {
            if (mEchoPos >= 0) Arrays.fill(mEchoLine, 0);
            mEchoPos = -1;
            return;
        }
        if (mEchoPos < 0) mEchoPos = 0;
        int late = Math.max(1, Math.min(size - 1, (int) (ms * mRate / 1000)));
        float back = 0.25f + 0.4f * much;
        for (int i = 0; i < n; i++) {
            int r = mEchoPos - late;
            if (r < 0) r += size;
            float wet = mEchoLine[r];
            mEchoLow += 0.45f * (wet - mEchoLow); // every time a little duller, like real walls
            mEchoLine[mEchoPos] = x[i] + back * mEchoLow + 1e-18f;
            x[i] += 0.85f * much * wet;
            if (++mEchoPos >= size) mEchoPos = 0;
        }
    }

    private boolean mHallOn;

    private void hall(float[] x, int n, float much) {
        if (much <= 0) {
            if (mHallOn) {
                for (float[] a : mComb) Arrays.fill(a, 0);
                for (float[] a : mPass) Arrays.fill(a, 0);
                mHallOn = false;
            }
            return;
        }
        mHallOn = true;
        float back = 0.72f + 0.2f * much;
        for (int i = 0; i < n; i++) {
            float in = x[i] * 0.16f + 1e-18f, sum = 0;
            for (int c = 0; c < 4; c++) {
                float[] line = mComb[c];
                float o = line[mCombPos[c]];
                mCombLow[c] = o * 0.75f + mCombLow[c] * 0.25f;
                line[mCombPos[c]] = in + mCombLow[c] * back;
                if (++mCombPos[c] >= line.length) mCombPos[c] = 0;
                sum += o;
            }
            for (int c = 0; c < 2; c++) {
                float[] line = mPass[c];
                float o = line[mPassPos[c]];
                line[mPassPos[c]] = sum + o * 0.5f;
                sum = o - sum;
                if (++mPassPos[c] >= line.length) mPassPos[c] = 0;
            }
            x[i] = x[i] * (1 - 0.35f * much) + 0.8f * much * sum;
        }
    }

    /** RBJ filters. */
    public static final class Biquad {
        private float b0 = 1, b1, b2, a1, a2, x1, x2, y1, y2;

        public void clear() {
            b0 = 1;
            b1 = b2 = a1 = a2 = 0;
            x1 = x2 = y1 = y2 = 0;
        }

        void highPass(float hz, int rate) {
            if (hz <= 0) return;
            double w = 2 * Math.PI * hz / rate, c = Math.cos(w), al = Math.sin(w) / 1.4142, a0 = 1 + al;
            put((1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - al) / a0);
        }

        void lowPass(float hz, int rate) {
            if (hz <= 0 || hz >= rate * 0.45f) return;
            double w = 2 * Math.PI * hz / rate, c = Math.cos(w), al = Math.sin(w) / 1.4142, a0 = 1 + al;
            put((1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0);
        }

        public void peak(float hz, float db, float q, int rate) {
            if (hz >= rate * 0.45f) return;
            double g = Math.pow(10, db / 40), w = 2 * Math.PI * hz / rate, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al / g;
            put((1 + al * g) / a0, -2 * c / a0, (1 - al * g) / a0, -2 * c / a0, (1 - al / g) / a0);
        }

        /** Everything below (low) or above (not low) hz louder or softer. */
        public void shelf(boolean low, float hz, float db, int rate) {
            if (hz >= rate * 0.45f) return;
            double g = Math.pow(10, db / 40), w = 2 * Math.PI * hz / rate, c = low ? Math.cos(w) : -Math.cos(w);
            double al = Math.sin(w) / 1.4142, r = 2 * Math.sqrt(g) * al, s = low ? 1 : -1;
            double a0 = (g + 1) + (g - 1) * c + r;
            put(g * ((g + 1) - (g - 1) * c + r) / a0, s * 2 * g * ((g - 1) - (g + 1) * c) / a0, g * ((g + 1) - (g - 1) * c - r) / a0,
                    s * -2 * ((g - 1) + (g + 1) * c) / a0, ((g + 1) + (g - 1) * c - r) / a0);
        }

        private void put(double p0, double p1, double p2, double q1, double q2) {
            b0 = (float) p0;
            b1 = (float) p1;
            b2 = (float) p2;
            a1 = (float) q1;
            a2 = (float) q2;
        }

        public float next(float x) {
            float y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2 + 1e-18f;
            x2 = x1;
            x1 = x;
            y2 = y1;
            y1 = y;
            return y;
        }
    }
}
