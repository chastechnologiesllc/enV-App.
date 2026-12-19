cmake_minimum_required(VERSION 3.20)
project(env_whisper_wasm LANGUAGES C CXX)

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "The browser Whisper runtime must be built with Emscripten.")
endif()
if(NOT DEFINED WHISPER_CPP_SOURCE_DIR OR NOT EXISTS "${WHISPER_CPP_SOURCE_DIR}/CMakeLists.txt")
  message(FATAL_ERROR "WHISPER_CPP_SOURCE_DIR must point to the pinned whisper.cpp source checkout.")
endif()

set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(WHISPER_CURL OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_METAL OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
# Keep the browser build single-threaded: enV does not require COOP/COEP headers
# that would isolate the entire app and interfere with cross-origin integrations.
# SIMD accelerates the CPU kernels without requiring SharedArrayBuffer.
add_compile_options(-msimd128)
add_link_options(-msimd128)
add_subdirectory("${WHISPER_CPP_SOURCE_DIR}" "${CMAKE_BINARY_DIR}/whisper.cpp" EXCLUDE_FROM_ALL)

add_executable(env-whisper-wasm whisper-wasm.cpp)
target_link_libraries(env-whisper-wasm PRIVATE whisper)
target_compile_features(env-whisper-wasm PRIVATE cxx_std_17)
target_link_options(env-whisper-wasm PRIVATE
  "--bind"
  "-sMODULARIZE=1"
  "-sEXPORT_ES6=1"
  "-sEXPORT_NAME=createWhisperModule"
  "-sENVIRONMENT=worker"
  "-sSINGLE_FILE=1"
  "-sFILESYSTEM=1"
  "-sEXPORTED_RUNTIME_METHODS=['FS']"
  "-sALLOW_MEMORY_GROWTH=1"
  # Use a smaller eager heap on phones; memory can grow as needed.
  "-sINITIAL_MEMORY=268435456"
  "-sMAXIMUM_MEMORY=1073741824"
  "-sSTACK_SIZE=8388608"
  "-sASSERTIONS=0"
)
if(DEFINED WHISPER_RUNTIME_OUTPUT_DIR AND NOT WHISPER_RUNTIME_OUTPUT_DIR STREQUAL "")
  set(_whisper_output "${WHISPER_RUNTIME_OUTPUT_DIR}")
else()
  set(_whisper_output "${CMAKE_BINARY_DIR}/runtime")
endif()
file(MAKE_DIRECTORY "${_whisper_output}")
set_target_properties(env-whisper-wasm PROPERTIES
  OUTPUT_NAME "whisper-runtime"
  SUFFIX ".js"
  RUNTIME_OUTPUT_DIRECTORY "${_whisper_output}"
)
