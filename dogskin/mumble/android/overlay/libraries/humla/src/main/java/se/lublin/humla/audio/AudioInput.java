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

import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.util.Log;

import se.lublin.humla.exception.AudioInitializationException;
import se.lublin.humla.exception.NativeAudioException;
import se.lublin.humla.protocol.AudioHandler;

/**
 * Created by andrew on 23/08/13.
 */
public class AudioInput implements Runnable {
    private static final String TAG = AudioInput.class.getName();

    public static final int[] SAMPLE_RATES = {48000, 44100, 16000, 8000};

    // AudioRecord state
    private AudioInputListener mListener;
    private AudioRecord mAudioRecord;
    private final String mEchoCancellationMethod;
    private AcousticEchoCanceler aec;
    private final int mFrameSize;
    // DOGSKIN: to open the microphone again when a phone gives us nothing
    private final int mSampleRate, mSource;
    private boolean mPlain;
    private static final int DEAD_MS = 4000, ERRORS = 10;

    private Thread mRecordThread;
    private volatile boolean mRecording;

    public AudioInput(AudioInputListener listener, int audioSource, int targetSampleRate,
                      String echoCancellationMethod)
            throws NativeAudioException, AudioInitializationException {
        mListener = listener;
        this.mEchoCancellationMethod = echoCancellationMethod;

        // Attempt to construct an AudioRecord with the target sample rate first.
        // If it fails, keep producing AudioRecord instances until we find one that initializes
        // correctly. Maybe one day Android will let us probe for supported sample rates, as we
        // aren't even guaranteed that 44100hz will work across all devices.
        for (int i = 0; i < SAMPLE_RATES.length + 1; i++) {
            int sampleRate = i == 0 ? targetSampleRate : SAMPLE_RATES[i - 1];
            try {
                mAudioRecord = setupAudioRecord(sampleRate, audioSource);
                if (enableEchoCancellation()) {
                    Log.w(TAG, "echo cancellation enabled: " + mEchoCancellationMethod);
                }
                break;
            } catch (AudioInitializationException e) {
                // Continue iteration, probing for a supported sample rate.
            }
        }

        if (mAudioRecord == null && audioSource != MediaRecorder.AudioSource.MIC) {
            // DOGSKIN: this phone cannot do the chosen kind of microphone: better the plain one than none
            for (int rate : SAMPLE_RATES) {
                try {
                    mAudioRecord = setupAudioRecord(rate, MediaRecorder.AudioSource.MIC);
                    mPlain = true;
                    break;
                } catch (AudioInitializationException e) {
                    // Continue iteration
                }
            }
        }

        if (mAudioRecord == null) {
            throw new AudioInitializationException("Unable to initialize AudioInput.");
        }

        mSource = audioSource;
        mSampleRate = mAudioRecord.getSampleRate();
        int sampleRate = mSampleRate;
        // FIXME: does not work properly if 10ms frames cannot be represented as integers
        mFrameSize = (sampleRate * AudioHandler.FRAME_SIZE) / AudioHandler.SAMPLE_RATE;
    }

    private static AudioRecord setupAudioRecord(int sampleRate, int audioSource) throws AudioInitializationException {
        int minBufferSize = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO,
                                                                AudioFormat.ENCODING_PCM_16BIT);
        if (minBufferSize <= 0)
            throw new AudioInitializationException("Invalid buffer size returned (unsupported sample rate).");

        AudioRecord audioRecord;
        try {
            audioRecord = new AudioRecord(audioSource, sampleRate, AudioFormat.CHANNEL_IN_MONO,
                                                 AudioFormat.ENCODING_PCM_16BIT, minBufferSize);
        } catch (IllegalArgumentException e) {
            throw new AudioInitializationException(e);
        }

        if(audioRecord.getState() == AudioRecord.STATE_UNINITIALIZED) {
            audioRecord.release();
            throw new AudioInitializationException("AudioRecord failed to initialize!");
        }

        return audioRecord;
    }

    private boolean enableEchoCancellation() {
        if (mEchoCancellationMethod.equals("system") /* android.media.audiofx.AcousticEchoCanceler */) {
            if (!AcousticEchoCanceler.isAvailable()) {
                Log.e(TAG, "could not enable system AEC: not available");
                return false;
            }
            if (aec != null) {
                aec.release();
            }
            aec = AcousticEchoCanceler.create(mAudioRecord.getAudioSessionId());
            if (aec == null) {
                Log.e(TAG, "could not enable system AEC: create failed");
                return false;
            }
            aec.setEnabled(true);
            return true;
        } else if (mEchoCancellationMethod.equals("none")) {
            Log.w(TAG, "echocancellation not enabled by user");
        } else {
            Log.w(TAG, "ignoring unknown echocancellation method: " + mEchoCancellationMethod);
        }
        return false;
    }

    /**
     * Starts the recording thread.
     * Not thread-safe.
     */
    public void startRecording() {
        mRecording = true;
        mRecordThread = new Thread(this);
        mRecordThread.start();
    }

    /**
     * Stops the record loop after the current iteration, joining it.
     * Not thread-safe.
     */
    public void stopRecording() {
        if(!mRecording) return;
        mRecording = false;
        try {
            mRecordThread.interrupt();
            mRecordThread.join();
            mRecordThread = null;
        } catch (InterruptedException e) {
            e.printStackTrace();
        }
    }

    /**
     * Stops the record loop and waits on it to finish.
     * Releases native audio resources.
     * NOTE: It is not safe to call startRecording after.
     */
    public void shutdown() {
        stopRecording();
        if(mAudioRecord != null) {
            if (aec != null) {
                aec.release();
                aec = null;
            }
            mAudioRecord.release();
            mAudioRecord = null;
        }
    }

    public boolean isRecording() {
        return mRecording;
    }

    /**
     * @return the sample rate used by the AudioRecord instance.
     */
    public int getSampleRate() {
        return mSampleRate;
    }

    /**
     * @return the frame size used, varying depending on the sample rate selected.
     */
    public int getFrameSize() {
        return mFrameSize;
    }

    @Override
    public void run() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO);

        Log.i(TAG, "started");

        begin();

        final short[] mAudioBuffer = new short[mFrameSize];
        // We loop when the 'recording' instance var is true instead of checking audio record state because we want to always cleanly shutdown.
        int errors = 0;
        long heardAt = System.currentTimeMillis();
        while(mRecording) {
            int shortsRead = mAudioRecord == null ? AudioRecord.ERROR_INVALID_OPERATION
                    : mAudioRecord.read(mAudioBuffer, 0, mFrameSize);
            long now = System.currentTimeMillis();
            if(shortsRead > 0) {
                errors = 0;
                if (!silent(mAudioBuffer, shortsRead)) heardAt = now;
                mListener.onAudioInputReceived(mAudioBuffer, mFrameSize);
            } else {
                if (errors++ == 0) Log.e(TAG, "Error fetching audio! AudioRecord error " + shortsRead);
                nap(20);
            }
            // A real microphone always has a little noise. Nothing but zeros or errors = the phone blocks this way of recording.
            if (errors >= ERRORS || now - heardAt > DEAD_MS) {
                reopen();
                errors = 0;
                heardAt = System.currentTimeMillis();
            }
        }

        try {
            if (mAudioRecord != null) mAudioRecord.stop();
        } catch (IllegalStateException e) {
            Log.w(TAG, "stop: " + e);
        }

        Log.i(TAG, "stopped");
    }

    private static boolean silent(short[] pcm, int n) {
        for (int i = 0; i < n; i++) if (pcm[i] != 0) return false;
        return true;
    }

    private static void nap(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            // stopRecording() wakes us; the loop looks at mRecording
        }
    }

    private void begin() {
        try {
            if (mAudioRecord != null) mAudioRecord.startRecording();
        } catch (IllegalStateException e) {
            Log.w(TAG, "start: " + e);
        }
    }

    /** Opens the microphone again: in turn the plain one without echo cancelling, and the one chosen in the settings. */
    private void reopen() {
        mPlain = !mPlain;
        Log.w(TAG, "DOGSKIN: nothing from the microphone, trying " + (mPlain ? "the plain one" : "the chosen one"));
        if (aec != null) {
            aec.release();
            aec = null;
        }
        if (mAudioRecord != null) {
            mAudioRecord.release();
            mAudioRecord = null;
        }
        try {
            mAudioRecord = setupAudioRecord(mSampleRate, mPlain ? MediaRecorder.AudioSource.MIC : mSource);
            if (!mPlain) enableEchoCancellation();
            begin();
        } catch (AudioInitializationException | RuntimeException e) {
            Log.w(TAG, "reopen: " + e);
            nap(500);
        }
    }

    public interface AudioInputListener {
        void onAudioInputReceived(short[] frame, int frameSize);
    }
}
