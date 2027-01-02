/*
 * DOGSKIN Voice - stereo mixer with Minecraft positions.
 *
 * Every voice is faded by distance (to 0 at the speaker's range), panned left / right from where the speaker
 * stands relative to where you look, a little quieter from behind, muffled under water, echoed in big rooms,
 * and scaled by your personal volume for that player. Whole-world and group mic voices play at full volume in
 * the middle. Without bridge data every voice plays normally (plain Mumble).
 *
 * Soft voices are lifted first (Leveler), and a limiter instead of a clipper keeps loud ones clean, so "louder" in the
 * settings really is louder. On the phone's own speaker everything plays in the middle.
 *
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.audio;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import se.lublin.humla.dogskin.DogskinBridge;
import se.lublin.humla.dogskin.DogskinConfig;
import se.lublin.humla.dogskin.DogskinFx;
import se.lublin.humla.protocol.AudioHandler;

public class SpatialMixer {
    private static final int ECHO_MAX = 14400; // 0.3 s at 48 kHz

    private static final class Voice {
        float left = -1f, right = -1f;
        float lowPass;
        float[] echo;
        int echoPos;
        final Leveler leveler = new Leveler();
    }

    /** Slowly brings the speech of one person to the usual level. Only lifts, never touches silence or noise. */
    static final class Leveler {
        static final float TARGET = 0.11f, SPEECH = 0.004f, MOST = 8f;
        private float power, gain = 1f;

        /** Gains for the start and the end of this block. */
        void next(float[] in, int n, boolean on, float[] fromTo) {
            fromTo[0] = gain;
            float want = 1f;
            if (on) {
                double sum = 0;
                for (int i = 0; i < n; i++) sum += in[i] * in[i];
                float p = (float) (sum / Math.max(1, n));
                float sec = n / (float) AudioHandler.SAMPLE_RATE;
                if (p > SPEECH * SPEECH) {
                    // follows a louder voice quickly, a softer one slowly
                    float t = p > power ? 0.15f : 1.2f;
                    power = power == 0f ? p : power + (p - power) * (1f - (float) Math.exp(-sec / t));
                }
                if (power > 0f) want = Math.max(1f, Math.min(MOST, TARGET / (float) Math.sqrt(power)));
                float up = (float) Math.pow(4.0, sec), down = (float) Math.pow(0.001, sec); // +12 dB / -60 dB a second
                want = Math.max(gain * down, Math.min(gain * up, want));
            }
            gain = want;
            fromTo[1] = gain;
        }
    }

    private final Map<Integer, Voice> mVoices = new HashMap<>();
    private float[] mMix = new float[0];
    private volatile boolean mMono;
    private float mPeak = LIMIT;
    private final float[] mLevel = new float[2];
    private static final float LIMIT = 0.95f;

    /** Everybody heard since the app was started: normalized name -> name as they write it. For the volume of single people. */
    private static final Map<String, String> HEARD = new java.util.LinkedHashMap<>();

    private static void heard(String name, String shown) {
        synchronized (HEARD) {
            if (!HEARD.containsKey(name) && HEARD.size() < 200) HEARD.put(name, shown.replace("%20", " ").replace('_', ' '));
        }
    }

    public static Map<String, String> heard() {
        synchronized (HEARD) {
            return new java.util.LinkedHashMap<>(HEARD);
        }
    }

    // bass, speech, treble
    private final DogskinFx.Biquad[] mTone = new DogskinFx.Biquad[6];
    private final float[] mToneSet = new float[3];

    private void tone(int frames) {
        float[] want = {DogskinConfig.bass, DogskinConfig.speech, DogskinConfig.treble};
        for (int b = 0; b < 3; b++) {
            if (mTone[2 * b] == null) {
                mTone[2 * b] = new DogskinFx.Biquad();
                mTone[2 * b + 1] = new DogskinFx.Biquad();
            }
            if (want[b] != mToneSet[b]) {
                mToneSet[b] = want[b];
                for (int c = 0; c < 2; c++) {
                    DogskinFx.Biquad f = mTone[2 * b + c];
                    if (want[b] == 0) f.clear();
                    else if (b == 1) f.peak(2200, want[b], 0.7f, AudioHandler.SAMPLE_RATE);
                    else f.shelf(b == 0, b == 0 ? 220 : 5500, want[b], AudioHandler.SAMPLE_RATE);
                }
            }
            if (want[b] == 0) continue;
            for (int c = 0; c < 2; c++) {
                DogskinFx.Biquad f = mTone[2 * b + c];
                for (int i = c; i < frames * 2; i += 2) mMix[i] = f.next(mMix[i]);
            }
        }
    }

    /** Out of the phone's own speaker: no left / right. */
    public void setMono(boolean mono) {
        mMono = mono;
    }

    /** Target gains for one speaker: [left, right, muffle, echoFactor, echoDelaySeconds]. */
    static float[] gains(String name, DogskinBridge.Snapshot s, boolean spatial) {
        float[] g = new float[]{1f, 1f, 0f, 0f, 0f};
        if (s == null) return g; // bridge not reachable: plain Mumble
        if (s.deaf) {
            g[0] = g[1] = 0f;
            return g;
        }
        DogskinBridge.Other o = s.others.get(name);
        if (o == null) { // not allowed to hear this player right now (too far, mic off, other group, not in game)
            DogskinBridge.hurry(); // or he has just come near
            g[0] = g[1] = 0f;
            return g;
        }
        float level = 1f;
        level *= o.call ? DogskinConfig.volCall : o.mode == DogskinBridge.MODE_WORLD ? DogskinConfig.volWorld
                : o.mode == DogskinBridge.MODE_GROUP ? DogskinConfig.volGroup : DogskinConfig.volNear;
        if (o.mode == DogskinBridge.MODE_NEAR) {
            float dx = o.x - s.x, dy = o.y - s.y, dz = o.z - s.z;
            float d = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
            float r = Math.max(1.01f, o.range);
            level *= d <= 1f ? 1f : (d >= r ? 0f : (float) Math.pow(1f - (d - 1f) / (r - 1f), 1.6));
            if (spatial && s.fx && d > 0.75f) {
                double yaw = Math.toRadians(s.yaw);
                // Minecraft: facing (-sin yaw, cos yaw) on x/z, right hand side (-cos yaw, -sin yaw)
                float fx = (float) -Math.sin(yaw), fz = (float) Math.cos(yaw);
                float rx = (float) -Math.cos(yaw), rz = (float) -Math.sin(yaw);
                float h = (float) Math.sqrt(dx * dx + dz * dz);
                if (h > 0.01f) {
                    float side = (dx * rx + dz * rz) / h;   // +1 right, -1 left
                    float front = (dx * fx + dz * fz) / h;  // +1 ahead, -1 behind
                    float back = front < 0f ? 1f + 0.22f * front : 1f;
                    float wide = 0.7f * Math.max(0f, Math.min(1.3f, DogskinConfig.width));
                    g[0] = (1f - wide * Math.max(0f, side)) * back;
                    g[1] = (1f - wide * Math.max(0f, -side)) * back;
                }
            }
            if (s.fx) {
                g[2] = Math.max(s.muffle, o.muffle);
                g[3] = s.echo;
                g[4] = s.delay;
            }
        }
        Integer pct = s.volumes.get(name);
        if (pct != null) level *= Math.max(0, Math.min(500, pct)) / 100f;
        g[0] *= level;
        g[1] *= level;
        return g;
    }

    /**
     * Mixes mono sources into an interleaved stereo buffer.
     * @param frames samples per source (mono) = frames written per channel
     */
    public void mix(List<AudioOutputSpeech.Result> sources, short[] out, int frames) {
        if (mMix.length < frames * 2) mMix = new float[frames * 2];
        java.util.Arrays.fill(mMix, 0, frames * 2, 0f);
        DogskinBridge.Snapshot snap = DogskinBridge.snapshot();
        boolean spatial = DogskinConfig.spatial && !mMono;
        float master = DogskinConfig.outputGain;
        Set<Integer> alive = new HashSet<>();

        for (AudioOutputSpeech.Result result : sources) {
            AudioOutputSpeech speech = result.getSpeechOutput();
            int session = speech.getSession();
            alive.add(session);
            String name = DogskinBridge.norm(speech.getUser().getName());
            heard(name, speech.getUser().getName());
            float[] g = gains(name, snap, spatial);
            Float own = DogskinConfig.people.get(name);
            if (own != null) {
                g[0] *= own;
                g[1] *= own;
            }
            Voice v = mVoices.get(session);
            if (v == null) {
                v = new Voice();
                mVoices.put(session, v);
            }
            float l0 = v.left < 0 ? g[0] : v.left, r0 = v.right < 0 ? g[1] : v.right;
            v.left = g[0];
            v.right = g[1];
            if (l0 < 0.0001f && r0 < 0.0001f && g[0] < 0.0001f && g[1] < 0.0001f) continue;

            float[] in = result.getSamples();
            int n = Math.min(frames, result.getNumSamples());
            v.leveler.next(in, n, DogskinConfig.level, mLevel);
            float lift = mLevel[0], liftStep = (mLevel[1] - mLevel[0]) / Math.max(1, n);
            float muffle = g[2], echoF = g[3];
            int delay = (int) (g[4] * AudioHandler.SAMPLE_RATE);
            float a = (float) (1.0 - Math.exp(-2.0 * Math.PI * 700.0 / AudioHandler.SAMPLE_RATE));
            boolean echoOn = echoF > 0.01f && delay > 200;
            if (echoOn && v.echo == null) v.echo = new float[ECHO_MAX];
            if (!echoOn && v.echo != null) {
                v.echo = null;
                v.echoPos = 0;
            }
            if (delay >= ECHO_MAX) delay = ECHO_MAX - 1;

            for (int i = 0; i < n; i++) {
                float x = in[i] * (lift + liftStep * i);
                if (muffle > 0.01f) {
                    v.lowPass += a * (x - v.lowPass);
                    x = x + muffle * (v.lowPass - x);
                }
                if (echoOn) {
                    int rd = v.echoPos - delay;
                    if (rd < 0) rd += ECHO_MAX;
                    float wet = v.echo[rd];
                    v.echo[v.echoPos] = x + echoF * 0.45f * wet;
                    x = x + echoF * wet;
                    if (++v.echoPos >= ECHO_MAX) v.echoPos = 0;
                }
                float t = (float) i / n;
                mMix[2 * i] += x * (l0 + (g[0] - l0) * t);
                mMix[2 * i + 1] += x * (r0 + (g[1] - r0) * t);
            }
        }
        mVoices.keySet().retainAll(alive);

        tone(frames);
        float side = mMono ? 0 : Math.max(-1, Math.min(1, DogskinConfig.balance));
        if (side != 0) {
            float l = side > 0 ? 1 - side : 1, r = side < 0 ? 1 + side : 1;
            for (int i = 0; i < frames; i++) {
                mMix[2 * i] *= l;
                mMix[2 * i + 1] *= r;
            }
        }

        // limiter: turns the whole mix down for as long as it is too loud, both sides alike
        final float release = (float) Math.exp(-1.0 / (0.12 * AudioHandler.SAMPLE_RATE));
        float peak = mPeak;
        for (int i = 0; i < frames; i++) {
            float l = mMix[2 * i] * master, r = mMix[2 * i + 1] * master;
            float now = Math.max(Math.abs(l), Math.abs(r));
            peak = Math.max(now, LIMIT + (peak - LIMIT) * release);
            float g = LIMIT / Math.max(LIMIT, peak);
            out[2 * i] = (short) (l * g * Short.MAX_VALUE);
            out[2 * i + 1] = (short) (r * g * Short.MAX_VALUE);
        }
        mPeak = peak;
    }
}
