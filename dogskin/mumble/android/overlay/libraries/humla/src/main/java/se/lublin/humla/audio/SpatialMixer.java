/*
 * DOGSKIN Voice - stereo mixer with Minecraft positions.
 *
 * Every voice is faded by distance (to 0 at the speaker's range), panned left / right from where the speaker
 * stands relative to where you look, a little quieter from behind, muffled under water, echoed in big rooms,
 * and scaled by your personal volume for that player. Whole-world and group mic voices play at full volume in
 * the middle. Without bridge data every voice plays normally (plain Mumble).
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
import se.lublin.humla.protocol.AudioHandler;

public class SpatialMixer {
    private static final int ECHO_MAX = 14400; // 0.3 s at 48 kHz

    private static final class Voice {
        float left = -1f, right = -1f;
        float lowPass;
        float[] echo;
        int echoPos;
    }

    private final Map<Integer, Voice> mVoices = new HashMap<>();
    private float[] mMix = new float[0];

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
            g[0] = g[1] = 0f;
            return g;
        }
        float level = 1f;
        if (o.mode == DogskinBridge.MODE_NEAR) {
            float dx = o.x - s.x, dy = o.y - s.y, dz = o.z - s.z;
            float d = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
            float r = Math.max(1.01f, o.range);
            level = d <= 1f ? 1f : (d >= r ? 0f : (float) Math.pow(1f - (d - 1f) / (r - 1f), 1.6));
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
                    g[0] = (1f - 0.7f * Math.max(0f, side)) * back;
                    g[1] = (1f - 0.7f * Math.max(0f, -side)) * back;
                }
            }
            if (s.fx) {
                g[2] = Math.max(s.muffle, o.muffle);
                g[3] = s.echo;
                g[4] = s.delay;
            }
        }
        Integer pct = s.volumes.get(name);
        if (pct != null) level *= Math.max(0, Math.min(200, pct)) / 100f;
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
        boolean spatial = DogskinConfig.spatial;
        float master = DogskinConfig.outputGain;
        Set<Integer> alive = new HashSet<>();

        for (AudioOutputSpeech.Result result : sources) {
            AudioOutputSpeech speech = result.getSpeechOutput();
            int session = speech.getSession();
            alive.add(session);
            String name = DogskinBridge.norm(speech.getUser().getName());
            float[] g = gains(name, snap, spatial);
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
                float x = in[i];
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

        for (int i = 0; i < frames * 2; i++) {
            float x = mMix[i] * master;
            // soft clip above 0.8 instead of hard clipping
            if (x > 0.8f) x = 0.8f + 0.2f * (float) Math.tanh((x - 0.8f) / 0.2f);
            else if (x < -0.8f) x = -0.8f + 0.2f * (float) Math.tanh((x + 0.8f) / 0.2f);
            out[i] = (short) (x * Short.MAX_VALUE);
        }
    }
}
