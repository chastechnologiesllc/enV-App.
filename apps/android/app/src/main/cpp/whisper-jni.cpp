#include <jni.h>
#include <algorithm>
#include <cstdint>
#include <sstream>
#include <string>
#include <vector>
#include "whisper.h"

namespace {
std::string json_escape(const char * input) {
    std::string out;
    for (const unsigned char ch : std::string(input ? input : "")) {
        switch (ch) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default: if (ch < 0x20) out += ' '; else out += static_cast<char>(ch);
        }
    }
    return out;
}
}

extern "C" JNIEXPORT jlong JNICALL
Java_com_chastech_env_NativeWhisperBindings_initialize(JNIEnv * env, jobject, jstring path) {
    const char * model_path = env->GetStringUTFChars(path, nullptr);
    if (!model_path) return 0;
    auto params = whisper_context_default_params();
    params.use_gpu = false;
    whisper_context * ctx = whisper_init_from_file_with_params(model_path, params);
    env->ReleaseStringUTFChars(path, model_path);
    return reinterpret_cast<jlong>(ctx);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_chastech_env_NativeWhisperBindings_transcribe(JNIEnv * env, jobject, jlong handle, jfloatArray pcm, jstring language, jboolean translate, jint threads) {
    auto * ctx = reinterpret_cast<whisper_context *>(handle);
    if (!ctx || !pcm) return env->NewStringUTF("[]");
    const jsize count = env->GetArrayLength(pcm);
    if (count <= 0 || count > 15 * WHISPER_SAMPLE_RATE) return env->NewStringUTF("[]");
    jboolean is_copy = JNI_FALSE;
    jfloat * samples = env->GetFloatArrayElements(pcm, &is_copy);
    if (!samples) {
        jclass exception = env->FindClass("java/lang/OutOfMemoryError");
        if (exception) env->ThrowNew(exception, "Could not allocate the local Whisper audio buffer.");
        return nullptr;
    }
    const char * language_code = language ? env->GetStringUTFChars(language, nullptr) : nullptr;
    if (language && !language_code) {
        std::fill(samples, samples + count, 0.0f);
        env->ReleaseFloatArrayElements(pcm, samples, JNI_ABORT);
        return nullptr;
    }
    auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.print_realtime = false;
    params.print_progress = false;
    params.print_timestamps = false;
    params.print_special = false;
    params.translate = translate == JNI_TRUE;
    params.language = (!language_code || std::string(language_code).empty() || std::string(language_code) == "auto") ? nullptr : language_code;
    params.n_threads = std::max(1, std::min(2, static_cast<int>(threads)));
    params.no_context = true;
    params.single_segment = false;
    params.no_timestamps = false;
    params.suppress_blank = true;

    const int result = whisper_full(ctx, params, samples, count);
    if (language_code) env->ReleaseStringUTFChars(language, language_code);
    std::fill(samples, samples + count, 0.0f);
    env->ReleaseFloatArrayElements(pcm, samples, JNI_ABORT);
    if (result != 0) {
        jclass exception = env->FindClass("java/lang/IllegalStateException");
        if (exception) env->ThrowNew(exception, "Whisper failed to transcribe this audio segment.");
        return nullptr;
    }

    std::ostringstream output;
    output << "[";
    const int segments = whisper_full_n_segments(ctx);
    for (int i = 0; i < segments; ++i) {
        if (i) output << ",";
        output << R"({"text":")" << json_escape(whisper_full_get_segment_text(ctx, i))
               << R"(","start":)"
               << (static_cast<double>(whisper_full_get_segment_t0(ctx, i)) / 100.0)
               << R"(,"end":)"
               << (static_cast<double>(whisper_full_get_segment_t1(ctx, i)) / 100.0) << "}";
    }
    output << "]";
    return env->NewStringUTF(output.str().c_str());
}

extern "C" JNIEXPORT void JNICALL
Java_com_chastech_env_NativeWhisperBindings_release(JNIEnv *, jobject, jlong handle) {
    auto * ctx = reinterpret_cast<whisper_context *>(handle);
    if (ctx) whisper_free(ctx);
}
