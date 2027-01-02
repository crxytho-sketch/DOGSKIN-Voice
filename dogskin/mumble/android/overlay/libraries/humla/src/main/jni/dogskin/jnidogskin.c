/* DOGSKIN Voice - noise removal (RNNoise 0.1.1, BSD-3, see COPYING-rnnoise.txt) for DogskinNoise.java. GPL-3.0. */
#include <jni.h>
#include <stdint.h>
#include "rnnoise.h"

#define N 480

JNIEXPORT jlong JNICALL Java_se_lublin_humla_dogskin_DogskinNoise_create(JNIEnv *env, jclass c) {
    (void) env; (void) c;
    return (jlong) (intptr_t) rnnoise_create(NULL);
}

/* 480 samples at 48 kHz, in place, in the range of a short. Returns how sure it is that somebody speaks (0..1). */
JNIEXPORT jfloat JNICALL Java_se_lublin_humla_dogskin_DogskinNoise_process(JNIEnv *env, jclass c, jlong st, jfloatArray pcm) {
    float in[N], out[N], p;
    (void) c;
    if (!st || (*env)->GetArrayLength(env, pcm) < N) return 0;
    (*env)->GetFloatArrayRegion(env, pcm, 0, N, in);
    p = rnnoise_process_frame((DenoiseState *) (intptr_t) st, out, in);
    (*env)->SetFloatArrayRegion(env, pcm, 0, N, out);
    return p;
}

JNIEXPORT void JNICALL Java_se_lublin_humla_dogskin_DogskinNoise_destroy(JNIEnv *env, jclass c, jlong st) {
    (void) env; (void) c;
    if (st) rnnoise_destroy((DenoiseState *) (intptr_t) st);
}
