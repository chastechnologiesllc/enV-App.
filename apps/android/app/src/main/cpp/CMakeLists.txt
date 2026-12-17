cmake_minimum_required(VERSION 3.22.1)
project(env_whisper_jni LANGUAGES C CXX)

include(FetchContent)
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(WHISPER_CURL OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_METAL OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)

FetchContent_Declare(whisper_cpp
  GIT_REPOSITORY https://github.com/ggml-org/whisper.cpp.git
  GIT_TAG 51c6961c7b64b406833f4b6a4a20e67142f69225
  GIT_SUBMODULES_RECURSE TRUE
)
FetchContent_MakeAvailable(whisper_cpp)
add_library(env_whisper_jni SHARED whisper-jni.cpp)
target_compile_features(env_whisper_jni PRIVATE cxx_std_17)
target_link_libraries(env_whisper_jni PRIVATE whisper log android)
