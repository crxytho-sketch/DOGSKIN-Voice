/*
 * DOGSKIN Voice - "listen to yourself": records a few seconds of our own voice and plays them as the others would hear them.
 * The recording is kept before the voice changer, so every voice can be tried on the same words. It stays in the memory of
 * the app and is gone when the page is left. While recording or playing nothing is sent to the voice room.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.util.Log;

import se.lublin.humla.audio.AudioInput;

public final class DogskinTry {
    private static final String TAG = "DogskinTry";
    public static final int IDLE = 0, RECORDING = 1, PLAYING = 2;
    public static final int SECONDS = 5;

    private static volatile int sState = IDLE;
    private static volatile long sStateUntil;
    private static volatile float sMeter;
    private static volatile long sMeterAt, sAskedAt = -100000;
    private static volatile int sRun; // goes up with every start and stop: an old thread sees that it is no longer wanted

    private static final Object LOCK = new Object();
    private static short[] sPcm = new short[0];
    private static int sLength, sRate = 48000;

    private DogskinTry() {
    }

    public static int state() {
        // whatever goes wrong, the microphone never stays closed
        if (sState != IDLE && now() > sStateUntil) sState = IDLE;
        return sState;
    }

    /** Nothing may leave the phone now. */
    public static boolean busy() {
        return state() != IDLE;
    }

    /** Somebody records, listens or looks at the meter. */
    public static boolean wanted() {
        return busy() || now() - sAskedAt < 1500;
    }

    public static boolean recorded() {
        synchronized (LOCK) {
            return sLength > sRate / 2;
        }
    }

    /** 0..1 of the seconds to record. */
    public static float progress() {
        synchronized (LOCK) {
            return sPcm.length == 0 ? 0 : sLength / (float) sPcm.length;
        }
    }

    /** How loud we are, in dB below the loudest (-96 = nothing), or 1 when no microphone runs. */
    public static float meterDb() {
        sAskedAt = now();
        if (now() - sMeterAt > 400) return 1;
        return sMeter < 0.000016f ? -96 : (float) (20 * Math.log10(sMeter));
    }

    static void meter(float rms) {
        sMeter = rms > sMeter ? rms : sMeter * 0.85f + rms * 0.15f;
        sMeterAt = now();
    }

    /** From the microphone, cleaned, before the voice changer. */
    static void feed(short[] frame, int n, int rate) {
        if (sState != RECORDING) return;
        synchronized (LOCK) {
            if (sState != RECORDING) return;
            if (sLength == 0 && (sRate != rate || sPcm.length != rate * SECONDS)) {
                sRate = rate;
                sPcm = new short[rate * SECONDS];
            }
            if (rate != sRate) return;
            int k = Math.min(n, sPcm.length - sLength);
            System.arraycopy(frame, 0, sPcm, sLength, k);
            sLength += k;
            if (sLength >= sPcm.length) sState = IDLE;
        }
    }

    /** Needs the microphone permission. Uses the voice room's microphone when that is running, or opens it for a moment. */
    public static void record() {
        final int run = ++sRun;
        final boolean live = now() - sMeterAt < 400;
        synchronized (LOCK) {
            sLength = 0;
            if (sPcm.length == 0) sPcm = new short[sRate * SECONDS];
            sStateUntil = now() + SECONDS * 1000 + 2500;
            sState = RECORDING;
        }
        if (live) return;
        new Thread(() -> {
            AudioInput input = null;
            DogskinMicChain chain = null;
            try {
                final DogskinMicChain[] c = new DogskinMicChain[1];
                input = new AudioInput((frame, n) -> {
                    DogskinMicChain m = c[0];
                    if (m == null) return;
                    try {
                        m.clean(frame, n);
                    } catch (RuntimeException e) {
                        Log.w(TAG, "clean: " + e);
                    }
                }, MediaRecorder.AudioSource.MIC, 48000, "none");
                c[0] = chain = new DogskinMicChain(input.getSampleRate());
                input.startRecording();
                while (run == sRun && state() == RECORDING) Thread.sleep(30);
            } catch (Throwable t) {
                Log.w(TAG, "record: " + t);
                if (run == sRun) sState = IDLE;
            } finally {
                try {
                    if (input != null) input.shutdown();
                } catch (Throwable t) {
                    Log.w(TAG, "close: " + t);
                }
                if (chain != null) chain.release();
            }
        }, "DogskinTry").start();
    }

    /**
     * Plays the recording through the voice that is chosen at this moment; it can be changed while it plays.
     * @param tryVoice the voice on the settings page, even if it is switched off; otherwise only what is really sent
     */
    @SuppressWarnings("deprecation")
    public static void play(final float volume, final boolean tryVoice) {
        final short[] pcm;
        final int rate, run = ++sRun;
        synchronized (LOCK) {
            if (sLength <= 0) return;
            pcm = java.util.Arrays.copyOf(sPcm, sLength);
            rate = sRate;
            sStateUntil = now() + pcm.length * 1000L / rate + 4000;
            sState = PLAYING;
        }
        new Thread(() -> {
            AudioTrack track = null;
            try {
                int n = rate / 100, min = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
                track = new AudioTrack(AudioManager.STREAM_MUSIC, rate, AudioFormat.CHANNEL_OUT_MONO,
                        AudioFormat.ENCODING_PCM_16BIT, Math.max(min, n * 8), AudioTrack.MODE_STREAM);
                DogskinFx fx = new DogskinFx(rate);
                short[] f = new short[n];
                track.play();
                DogskinFx.Params p = tryVoice ? DogskinConfig.fxTry : DogskinConfig.fx;
                int end = pcm.length + (p == null ? 0 : p.tail() * n) + n * 25; // the last words must come out of the phone, too
                for (int at = 0; at < end && run == sRun; at += n) {
                    java.util.Arrays.fill(f, (short) 0);
                    if (at < pcm.length) System.arraycopy(pcm, at, f, 0, Math.min(n, pcm.length - at));
                    p = tryVoice ? DogskinConfig.fxTry : DogskinConfig.fx;
                    if (p != null) fx.process(f, n, p);
                    if (volume != 1) for (int i = 0; i < n; i++) f[i] = (short) Math.max(-32768, Math.min(32767, f[i] * volume));
                    if (track.write(f, 0, n) < 0) break;
                }
            } catch (Throwable t) {
                Log.w(TAG, "play: " + t);
            } finally {
                if (run == sRun) sState = IDLE;
                try {
                    if (track != null) track.release();
                } catch (Throwable t) {
                    Log.w(TAG, "release: " + t);
                }
            }
        }, "DogskinTry").start();
    }

    public static void stop() {
        sRun++;
        sState = IDLE;
    }

    /** The page is left: nothing of the voice is kept. */
    public static void forget() {
        stop();
        synchronized (LOCK) {
            sLength = 0;
            sPcm = new short[0];
        }
    }

    private static long now() {
        return System.nanoTime() / 1000000L;
    }
}
