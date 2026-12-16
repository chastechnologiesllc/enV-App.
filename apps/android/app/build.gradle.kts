plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.chastech.env"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.chastech.env"
        minSdk = 26
        targetSdk = 36
        buildConfigField("String", "ENV_API_BASE_URL", "\"${providers.gradleProperty("ENV_API_BASE_URL").orNull ?: "https://env-q3mq.onrender.com"}\"")
        buildConfigField("boolean", "ANALYTICS_ENABLED", providers.gradleProperty("envAnalyticsEnabled").orNull ?: "false")
        buildConfigField("boolean", "ENV_ADS_ENABLED", providers.gradleProperty("envAdsEnabled").orNull ?: "false")
        buildConfigField("boolean", "ENV_ADS_PRIVACY_CONFIGURED", providers.gradleProperty("envAdsPrivacyConfigured").orNull ?: "false")
        buildConfigField("boolean", "ENV_AD_ACCESS_GATE_ENABLED", providers.gradleProperty("envAdAccessGateEnabled").orNull ?: "false")
        val adAccessToolIds = (providers.gradleProperty("envAdAccessToolIds").orNull ?: "").split(",").map { it.trim() }.filter { it.matches(Regex("[a-z0-9][a-z0-9-]{0,119}")) }.distinct().joinToString(",")
        buildConfigField("String", "ENV_AD_ACCESS_TOOL_IDS", "\"$adAccessToolIds\"")
        val adToolIds = (providers.gradleProperty("envAdSupportedToolIds").orNull ?: "").split(",").map { it.trim() }.filter { it.matches(Regex("[a-z0-9][a-z0-9-]{0,119}")) }.distinct().joinToString(",")
        val admobAppId = (providers.gradleProperty("envAdmobAppId").orNull ?: "ca-app-pub-3940256099942544~3347511713").filter { it.isLetterOrDigit() || it == '-' || it == '_' || it == '~' }
        val admobBannerUnit = providers.gradleProperty("envAdmobBannerAdUnitId").orNull ?: ""
        val gamRewardedUnitPath = providers.gradleProperty("envGamRewardedAdUnitPath").orNull ?: ""
        buildConfigField("String", "ENV_AD_SUPPORTED_TOOL_IDS", "\"$adToolIds\"")
        buildConfigField("String", "ENV_ADMOB_APP_ID", "\"$admobAppId\"")
        buildConfigField("String", "ENV_ADMOB_BANNER_AD_UNIT_ID", "\"$admobBannerUnit\"")
        buildConfigField("String", "ENV_GAM_REWARDED_AD_UNIT_PATH", "\"$gamRewardedUnitPath\"")
        manifestPlaceholders["envAdmobAppId"] = admobAppId
        versionCode = 7
        versionName = "1.1.1"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
        vectorDrawables { useSupportLibrary = true }
    }

    // Keep the canonical catalog in apps/shared; do not duplicate its records.
    sourceSets["main"].assets.srcDir(file("../../shared"))
    sourceSets["test"].resources.srcDir(file("../../shared"))
    sourceSets["test"].resources.srcDir(file("../../../tests/fixtures"))
    // The game preview test needs a graphics-capable emulator; keep it separate from
    // the general Android suite, which also runs on SwiftShader-only emulators.
    if (providers.gradleProperty("envNativeGameTest").orNull == "true") {
        sourceSets["androidTest"].java.srcDir("src/gamePreviewTest/java")
    }

    val keystorePath = System.getenv("ANDROID_KEYSTORE_FILE")
    val keystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
    val keyAliasValue = System.getenv("ANDROID_KEY_ALIAS")
    val keyPasswordValue = System.getenv("ANDROID_KEY_PASSWORD")
    val releaseSigningValues = listOf(keystorePath, keystorePassword, keyAliasValue, keyPasswordValue)
    val hasReleaseKey = releaseSigningValues.all { !it.isNullOrBlank() }
    val hasPartialReleaseKey = releaseSigningValues.any { !it.isNullOrBlank() }
    val requiresProductionSigning = providers.gradleProperty("envRequireProductionSigning").orNull == "true"

    if (hasPartialReleaseKey && !hasReleaseKey) {
        throw GradleException("Android release signing is incomplete. Set ANDROID_KEYSTORE_FILE, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, and ANDROID_KEY_PASSWORD.")
    }
    if (requiresProductionSigning && !hasReleaseKey) {
        throw GradleException("This upload build requires the production Android signing keystore and all signing credentials.")
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = keystorePassword
                keyAlias = keyAliasValue
                keyPassword = keyPasswordValue
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseKey) signingConfig = signingConfigs.getByName("release")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
    externalNativeBuild {
        cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "3.22.1" }
    }
    defaultConfig.externalNativeBuild {
        cmake { cppFlags += "-std=c++17"; arguments += listOf("-DANDROID_STL=c++_shared") }
    }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.05.01")
    implementation(composeBom)
    androidTestImplementation(composeBom)
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.runtime:runtime-livedata")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("net.lingala.zip4j:zip4j:2.11.6")
    implementation("com.caverock:androidsvg-aar:1.4")
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.camera:camera-camera2:1.5.3")
    implementation("androidx.camera:camera-lifecycle:1.5.3")
    implementation("androidx.camera:camera-video:1.5.3")
    implementation("androidx.camera:camera-view:1.5.3")
    implementation("androidx.camera:camera-effects:1.5.3")
    // CameraX applies Media3 effects to preview, photo and recorded video frames.
    implementation("androidx.camera.media3:media3-effect:1.0.0-alpha04")
    implementation("androidx.media3:media3-effect:1.5.1")
    implementation("androidx.media3:media3-common:1.5.1")
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-transformer:1.5.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.tom-roush:pdfbox-android:2.0.27.0")
    // Optional Google ads are disabled unless a publisher and UMP message setup are supplied.
    implementation("com.google.android.libraries.ads.mobile.sdk:ads-mobile-sdk:1.6.0")
    implementation("com.google.android.ump:user-messaging-platform:4.0.0")
    // Native whisper.cpp is built with the Android NDK; only model weights are downloaded to app-private storage on first use.
    // Bundled on-device OCR model; no runtime model download or remote service.
    implementation("com.google.mlkit:text-recognition:16.0.1")
    // Bundled, on-device face landmarks and tracking for original local camera effects.
    implementation("com.google.mlkit:face-detection:16.1.7")
    implementation("com.google.android.gms:play-services-nearby:19.3.0")
    // The play preview uses the native Godot runtime, not a WebView.
    implementation("org.godotengine:godot:4.6.3.stable")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.compose.ui:ui-test-junit4-accessibility")
    debugImplementation("androidx.compose.ui:ui-tooling")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
