#include "whisper.h"
#include <emscripten.h>
#include <emscripten/bind.h>
#include <algorithm>
#include <cstdint>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
whisper_context * g_context = nullptr;

bool init_model(const std::string & path) {
    if (g_context) {
        whisper_free(g_context);
        g_context = nullptr;
    }
    whisper_context_params params = whisper_context_default_params();
    params.use_gpu = false;
    g_context = whisper_init_from_file_with_params(path.c_str(), params);
    return g_context != nullptr;
}

void release_model() {
    if (g_context) {
        whisper_free(g_context);
        g_context = nullptr;
    }
}

emscripten::val transcribe(emscripten::val audio, std::string language, bool translate, int requested_threads) {
    using emscripten::val;
    if (!g_context) throw std::runtime_error("Whisper model is not loaded.");
    const int count = audio["length"].as<int>();
    if (count <= 0 || count > 30 * WHISPER_SAMPLE_RATE) {
        throw std::runtime_error("Audio segment must contain between 1 sample and 30 seconds.");
    }

    std::vector<float> pcm(static_cast<size_t>(count));
    val heap = val::module_property("HEAPU8");
    val memory = heap["buffer"];
    val memory_view = audio["constructor"].new_(memory, reinterpret_cast<uintptr_t>(pcm.data()), count);
    memory_view.call<void>("set", audio);

    whisper_full_params params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.print_realtime = false;
    params.print_progress = false;
    params.print_timestamps = false;
    params.print_special = false;
    params.translate = translate;
    params.language = language.empty() || language == "auto" ? nullptr : language.c_str();
    params.n_threads = std::max(1, std::min(2, requested_threads));
    params.no_context = true;
    params.single_segment = false;
    params.no_timestamps = false;
    params.suppress_blank = true;

    if (whisper_full(g_context, params, pcm.data(), static_cast<int>(pcm.size())) != 0) {
        std::fill(pcm.begin(), pcm.end(), 0.0f);
        throw std::runtime_error("Whisper could not transcribe this audio segment.");
    }

    val result = val::array();
    const int segments = whisper_full_n_segments(g_context);
    for (int i = 0; i < segments; ++i) {
        val item = val::object();
        item.set("text", std::string(whisper_full_get_segment_text(g_context, i)));
        item.set("start", static_cast<double>(whisper_full_get_segment_t0(g_context, i)) / 100.0);
        item.set("end", static_cast<double>(whisper_full_get_segment_t1(g_context, i)) / 100.0);
        result.call<void>("push", item);
    }
    std::fill(pcm.begin(), pcm.end(), 0.0f);
    return result;
}
}

EMSCRIPTEN_BINDINGS(env_whisper) {
    emscripten::function("initModel", &init_model);
    emscripten::function("releaseModel", &release_model);
    emscripten::function("transcribe", &transcribe);
}
