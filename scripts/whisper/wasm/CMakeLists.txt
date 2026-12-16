cmake_minimum_required(VERSION 3.20)
project(env_whisper_wasm LANGUAGES C CXX)

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "The enV browser Whisper runtime must be built with Emscripten.")
endif()
if(NOT DEFINED WHISPER_CPP_SOURCE_DIR OR NOT EXISTS "${WHISPER_CPP_SOURCE_DIR}/CMakeLists.txt")
  message(FATAL_ERROR "WHISPER_CPP_SOURCE_DIR must point to the pinned whisper.cpp checkout.")
endif()

set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(WHISPER_CURL OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_METAL OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
add_subdirectory("${WHISPER_CPP_SOURCE_DIR}" "${CMAKE_BINARY_DIR}/whisper.cpp" EXCLUDE_FROM_ALL)

add_executable(env-whisper-wasm whisper-wasm.cpp)
target_link_libraries(env-whisper-wasm PRIVATE whisper)
target_compile_features(env-whisper-wasm PRIVATE cxx_std_17)
target_link_options(env-whisper-wasm PRIVATE
  "--bind"
  "-sMODULARIZE=1"
  "-sEXPORT_NAME=createWhisperModule"
  "-sENVIRONMENT=worker"
  "-sSINGLE_FILE=1"
  "-sFILESYSTEM=1"
  "-sEXPORTED_RUNTIME_METHODS=['FS']"
  "-sALLOW_MEMORY_GROWTH=1"
  "-sINITIAL_MEMORY=268435456"
  "-sMAXIMUM_MEMORY=1073741824"
  "-sSTACK_SIZE=8388608"
  "-sASSERTIONS=0"
)
set_target_properties(env-whisper-wasm PROPERTIES
  OUTPUT_NAME "whisper-runtime"
  SUFFIX ".js"
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../../../public/vendor/whisper"
)
