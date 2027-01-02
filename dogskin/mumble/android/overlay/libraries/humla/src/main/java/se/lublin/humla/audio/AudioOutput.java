/*
 * Copyright (C) 2014 Andrew Comminos
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

package se.lublin.humla.audio;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.util.Log;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantLock;

import se.lublin.humla.dogskin.DogskinConfig;
import se.lublin.humla.exception.AudioInitializationException;
import se.lublin.humla.exception.NativeAudioException;
import se.lublin.humla.model.TalkState;
import se.lublin.humla.model.User;
import se.lublin.humla.net.HumlaUDPMessageType;
import se.lublin.humla.net.PacketBuffer;
import se.lublin.humla.protocol.AudioHandler;

/**
 * Created by andrew on 16/07/13.
 */
public class AudioOutput implements Runnable, AudioOutputSpeech.TalkStateListener {
    private static final String TAG = AudioOutput.class.getName();

    private Map<Integer, AudioOutputSpeech> mAudioOutputs = new HashMap<>();
    private AudioTrack mAudioTrack;
    private int mBufferSize;
    private Thread mThread;
    private final Object mInactiveLock = new Object(); // Lock that the audio thread waits on when there's no audio to play. Wake when we get a frame.
    private final Lock mPacketLock;
    private volatile boolean mRunning = false;
    private Handler mMainHandler;
    private AudioOutputListener mListener;
    private final SpatialMixer mMixer; // DOGSKIN: stereo 3D mixer
    private int mAudioStream;
    private AudioManager mAudioManager;
    private boolean mDucking;
    private long mLastAudioAt;
    private long mRouteAt; // DOGSKIN: when we last looked where the sound comes out
    private final AudioManager.OnAudioFocusChangeListener mFocusListener = new AudioManager.OnAudioFocusChangeListener() {
        @Override
        public void onAudioFocusChange(int focusChange) {
        }
    };
    private ExecutorService mDecodeExecutorService;

    public AudioOutput(AudioOutputListener listener) {
        mListener = listener;
        mMainHandler = new Handler(Looper.getMainLooper());
        mDecodeExecutorService = Executors.newFixedThreadPool(Math.min(3, Runtime.getRuntime().availableProcessors()));
        mPacketLock = new ReentrantLock();
        mMixer = new SpatialMixer();
    }

    public Thread startPlaying(int audioStream) throws AudioInitializationException {
        if (mThread != null || mRunning)
            return null;

        int minBufferSize = AudioTrack.getMinBufferSize(AudioHandler.SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
        // mBufferSize = samples per channel mixed at a time (as in mono Humla)
        mBufferSize = Math.min(minBufferSize, AudioHandler.FRAME_SIZE * 12);
        int stereoBytes = Math.max(AudioTrack.getMinBufferSize(AudioHandler.SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT), mBufferSize * 4);
        Log.v(TAG, "Using buffer size " + mBufferSize + " (stereo " + stereoBytes + " bytes), system's min buffer size: " + minBufferSize);
        mAudioStream = audioStream;
        Context ctx = DogskinConfig.appContext;
        mAudioManager = ctx == null ? null : (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);

        try {
            mAudioTrack = new AudioTrack(audioStream,
                    AudioHandler.SAMPLE_RATE,
                    AudioFormat.CHANNEL_OUT_STEREO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    stereoBytes,
                    AudioTrack.MODE_STREAM);
        } catch (IllegalArgumentException e) {
            throw new AudioInitializationException(e);
        }

        mRunning = true; // DOGSKIN: before the thread runs, or an early stop would leave it playing for ever
        mThread = new Thread(this);
        mThread.start();
        return mThread;
    }

    public void stopPlaying() {
        if(!mRunning) {
            mDecodeExecutorService.shutdown();
            return;
        }

        mRunning = false;
        synchronized (mInactiveLock) {
            mInactiveLock.notify(); // Wake inactive lock if active
        }
        try {
            mThread.join();
        } catch (InterruptedException e) {
            e.printStackTrace();
        }
        mThread = null;
        mDecodeExecutorService.shutdown(); // DOGSKIN: else every reconnect leaves its decoding threads behind

        mPacketLock.lock();
        for(AudioOutputSpeech speech : mAudioOutputs.values()) {
            speech.destroy();
        }
        mPacketLock.unlock();

        mAudioOutputs.clear();
        releaseDuck();
        mAudioTrack.release();
        mAudioTrack = null;
    }

    public boolean isPlaying() {
        return mRunning;
    }

    @Override
    public void run() {
        Log.v(TAG, "Started thread.");
        android.os.Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
        mAudioTrack.play();

        final short[] mix = new short[mBufferSize * 2]; // interleaved stereo

        while(mRunning) {
            checkRoute();
            if(fetchAudio(mix, 0, mBufferSize)) {
                mLastAudioAt = System.currentTimeMillis();
                if (DogskinConfig.duck) requestDuck();
                if (mEchoPossible) se.lublin.humla.dogskin.DogskinVoice.played(mix, mBufferSize);
                if (mAudioTrack.write(mix, 0, mBufferSize * 2) < 0) reopenTrack();
            } else if (mDucking) {
                // Keep the game turned down through short pauses between words.
                if (System.currentTimeMillis() - mLastAudioAt > 900 || !DogskinConfig.duck) {
                    releaseDuck();
                } else {
                    synchronized (mInactiveLock) {
                        try {
                            mInactiveLock.wait(150);
                        } catch (InterruptedException e) {
                            e.printStackTrace();
                        }
                    }
                }
            } else {
                Log.v(TAG, "Pausing thread.");
                synchronized (mInactiveLock) {
                    mAudioTrack.flush();
                    mAudioTrack.pause();

                    try {
                        mInactiveLock.wait();
                    } catch (InterruptedException e) {
                        e.printStackTrace();
                    }

                    mAudioTrack.play();
                }
                Log.v(TAG, "Resuming thread.");
            }
        }

        mAudioTrack.flush();
        mAudioTrack.stop();
    }

    /**
     * Fetches audio data from registered audio output users and mixes them into the given buffer.
     * TODO: add priority speaker support.
     * @param buffer The buffer to mix output data into.
     * @param bufferOffset The offset of the
     * @param bufferSize The size of the buffer.
     * @return true if the buffer contains audio data.
     */
    private boolean fetchAudio(short[] buffer, int bufferOffset, int bufferSize) {
        Arrays.fill(buffer, bufferOffset, bufferOffset + bufferSize * 2, (short) 0);
        final List<AudioOutputSpeech.Result> sources = new ArrayList<>();
        try {
            mPacketLock.lock();
            // DOGSKIN: up to three voices are unpacked here at once. Waking up to eight other threads a hundred times a second
            // costs more than the work itself; only a crowd is shared among them.
            List<AudioOutputSpeech.Result> results = new ArrayList<>();
            if (mAudioOutputs.size() <= 3) {
                for (AudioOutputSpeech speech : mAudioOutputs.values()) results.add(speech.call());
            } else {
                for (Future<AudioOutputSpeech.Result> future : mDecodeExecutorService.invokeAll(mAudioOutputs.values())) results.add(future.get());
            }
            for (AudioOutputSpeech.Result result : results) {
                if (result.isAlive()) {
                    sources.add(result);
                } else {
                    AudioOutputSpeech speech = result.getSpeechOutput();
                    Log.v(TAG, "Deleted audio user " + speech.getUser().getName());
                    mAudioOutputs.remove(speech.getSession());
                    speech.destroy();
                }
            }
        } catch (InterruptedException e) {
            e.printStackTrace();
            return false;
        } catch (Exception e) {
            e.printStackTrace();
            return false;
        } finally {
            mPacketLock.unlock();
        }

        if (sources.size() == 0)
            return false;

        try {
            mMixer.mix(sources, buffer, bufferSize);
        } catch (Throwable t) {
            // DOGSKIN: never let the 3D mixer take the app down - fall back to a plain mix in the middle
            Log.e(TAG, "DOGSKIN mixer failed, plain mix", t);
            float[] acc = new float[bufferSize];
            for (AudioOutputSpeech.Result r : sources) {
                float[] in = r.getSamples();
                int n = Math.min(bufferSize, Math.min(in.length, r.getNumSamples()));
                for (int i = 0; i < n; i++) acc[i] += in[i];
            }
            for (int i = 0; i < bufferSize; i++) {
                short v = (short) (Math.max(-1f, Math.min(1f, acc[i])) * Short.MAX_VALUE);
                buffer[2 * i] = v;
                buffer[2 * i + 1] = v;
            }
        }
        return true;
    }

    /** DOGSKIN: false with headphones on a wire: nothing can come back into the microphone. */
    private boolean mEchoPossible = true;

    /** DOGSKIN: the phone took the playback away (other headphones, another sound mode): open it again instead of staying silent. */
    @SuppressWarnings("deprecation")
    private void reopenTrack() {
        Log.w(TAG, "DOGSKIN: playback lost, opening it again");
        try {
            AudioTrack fresh = new AudioTrack(mAudioStream, AudioHandler.SAMPLE_RATE, AudioFormat.CHANNEL_OUT_STEREO,
                    AudioFormat.ENCODING_PCM_16BIT, Math.max(mBufferSize * 4, AudioTrack.getMinBufferSize(AudioHandler.SAMPLE_RATE,
                    AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT)), AudioTrack.MODE_STREAM);
            if (fresh.getState() == AudioTrack.STATE_INITIALIZED) {
                AudioTrack old = mAudioTrack;
                fresh.play();
                mAudioTrack = fresh;
                old.release();
                return;
            }
            fresh.release();
        } catch (RuntimeException e) {
            Log.w(TAG, "DOGSKIN reopen: " + e);
        }
        try {
            Thread.sleep(300);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /**
     * DOGSKIN: without headphones left / right makes no sense (a phone held sideways plays one side out of the tiny earpiece),
     * so the phone's own speaker gets everything in the middle. If a phone sends us to the earpiece alone, ask for the speaker.
     */
    @SuppressWarnings("deprecation")
    private void checkRoute() {
        long now = System.currentTimeMillis();
        if (now - mRouteAt < 500) return;
        mRouteAt = now;
        boolean phone = false;
        try {
            if (android.os.Build.VERSION.SDK_INT >= 23) {
                android.media.AudioDeviceInfo d = mAudioTrack.getRoutedDevice();
                int type = d == null ? 0 : d.getType();
                // 3 headset, 4 headphones, 22 USB headset
                mEchoPossible = type != 3 && type != 4 && type != 22;
                boolean ear = type == android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                phone = ear || type == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER || type == 24; // 24 = "safe" speaker
                if (ear && DogskinConfig.speakerFull && mAudioStream != AudioManager.STREAM_VOICE_CALL && mAudioManager != null) {
                    mAudioManager.setSpeakerphoneOn(true);
                }
            } else if (mAudioManager != null) {
                phone = !mAudioManager.isWiredHeadsetOn() && !mAudioManager.isBluetoothA2dpOn() && !mAudioManager.isBluetoothScoOn();
            }
        } catch (Throwable t) {
            Log.w(TAG, "DOGSKIN route: " + t);
        }
        mMixer.setMono(phone && DogskinConfig.speakerFull);
    }

    /** DOGSKIN: ask Android to turn other apps (the game) down while voices play. */
    @SuppressWarnings("deprecation")
    private void requestDuck() {
        if (mDucking || mAudioManager == null) return;
        try {
            mAudioManager.requestAudioFocus(mFocusListener, mAudioStream,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            mDucking = true;
        } catch (Throwable e) {
            Log.w(TAG, "audio focus: " + e);
        }
    }

    @SuppressWarnings("deprecation")
    private void releaseDuck() {
        if (!mDucking || mAudioManager == null) return;
        mDucking = false;
        try {
            mAudioManager.abandonAudioFocus(mFocusListener);
        } catch (Throwable e) {
            Log.w(TAG, "audio focus: " + e);
        }
    }

    public void queueVoiceData(byte[] data, HumlaUDPMessageType messageType) {
        if(!mRunning)
            return;

        byte msgFlags = (byte) (data[0] & 0x1f);
        PacketBuffer pds = new PacketBuffer(data, data.length);
        pds.skip(1);
        int session = (int) pds.readLong();
        User user = mListener.getUser(session);
        if(user != null && !user.isLocalMuted()) {
            // TODO check for whispers here
            int seq = (int) pds.readLong();

            // Synchronize so we don't destroy an output while we add a buffer to it.
            mPacketLock.lock();
            AudioOutputSpeech aop = mAudioOutputs.get(session);
            if(aop != null && aop.getCodec() != messageType) {
                aop.destroy();
                aop = null;
            }
            if(aop == null) {
                try {
                    aop = new AudioOutputSpeech(user, messageType, mBufferSize, this);
                } catch (NativeAudioException e) {
                    Log.v(TAG, "Failed to create audio user " + user.getName());
                    e.printStackTrace();
                    mPacketLock.unlock(); // DOGSKIN: else nobody is heard any more
                    return;
                }
                Log.v(TAG, "Created audio user " + user.getName());
                mAudioOutputs.put(session, aop);
            }
            mPacketLock.unlock();

            PacketBuffer dataBuffer = new PacketBuffer(pds.bufferBlock(pds.left()));
            aop.addFrameToBuffer(dataBuffer, msgFlags, seq);

            synchronized (mInactiveLock) {
                mInactiveLock.notify();
            }
        }

    }

    @Override
    public void onTalkStateUpdated(final int session, final TalkState state) {
        mMainHandler.post(new Runnable() {
            @Override
            public void run() {
                final User user = mListener.getUser(session);
                if(user != null && user.getTalkState() != state) {
                    user.setTalkState(state);
                    mListener.onUserTalkStateUpdated(user);
                }
            }
        });
    }

    public static interface AudioOutputListener {
        /**
         * Called when a user's talking state is changed.
         * @param user The user whose talking state has been modified.
         */
        public void onUserTalkStateUpdated(User user);

        /**
         * Used to set audio-related user data.
         * @return The user for the associated session.
         */
        public User getUser(int session);
    }
}
