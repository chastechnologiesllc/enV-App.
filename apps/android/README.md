# enV Android

Standalone native Android application for enV, written in **Kotlin + Jetpack Compose**. The native app keeps the project's existing catalog, shell, engine IDs, and shared generated data as its source of truth. It is not an Expo or React-Native app.

The native execution boundary is explicit:

- **Offline-native:** 7,752 active catalog tools are declared with local Kotlin/Swift execution paths in the shared matrix.
- **Backend-native:** 1,619 active tools use the configured enV application API/processor contract.
- **Web-only:** 629 active tools are not yet available in either native app. The largest remaining families include mockups, screenshots, celebrations, photography, food, and travel.
- **Declared executable in both native apps:** 9,371/10,000 active tools (93.71%); the shared execution matrix has zero Android/iOS coverage divergences.
- **Native implementation tranches:** Focus Timer, Pomodoro, Stopwatch, 13 deterministic AI micro-tools, and 51 agenda/schedule/RSVP/check-in templates now have exact-ID implementations; Kotlin source and unit tests still require Android CI/build validation.
- **Planned:** 0 catalog entries are marked as unavailable.

There is no general WebView or website execution fallback for the 629 Web-only catalog tools. The sole exception is the APCA entry point inside Color Contrast Studio: it opens the existing HTTPS web-content implementation in an isolated in-app WebView. APCA scoring remains out of the native engine; the native foreground/background fields are not copied into the web page, which requires an internet connection.

No catalog record is currently marked Coming Soon. Android and iOS share the same execution-coverage audit, so an active tool cannot silently exist on only one native platform.

## Requirements

- Package/application ID: `com.chastech.env`
- Version: `1.1.0` (`versionCode 6`)
- `minSdk 26`, `targetSdk/compileSdk 36`
- Offline catalog source: `../../shared/catalog.json` is included directly as an Android asset through `sourceSets`; it is not duplicated.
- Native shell: Home, Tools, Search, Saved, Account
- Local favorites: Android `SharedPreferences`

## Build, run, and test

From this directory:

```bash
./gradlew assembleDebug
./gradlew test
./gradlew lint
```

Install on a connected device/emulator with an Android SDK configured:

```bash
./gradlew installDebug
adb shell am start -n com.chastech.env/.MainActivity
```

The project uses Gradle Wrapper 8.9, Android Gradle Plugin 8.7.3, Kotlin 2.0.21, and pinned dependency versions. Java 17 is the compile target (JDK 21 is also supported by the Gradle toolchain).

## Coverage and execution audit

The shared catalog contains **10,000 records across 42 active categories**. Run `npm run check:native-coverage` and `npm run check:native-executability` from the repository root to audit the Android/iOS manifests against the canonical web catalog. Web-only tools must not be represented as locally executable until their Kotlin and Swift handlers and tests are in place.

Native execution data is generated from the web engine definitions into `apps/shared/` and then consumed by Kotlin. The calculator-standard tranche has an explicit generated DSL audited by `npm run check:native-calculators`.

## Validation note

In the Linux development sandbox, the Android Gradle wrapper cannot complete a build when the Gradle distribution is not already cached because the environment has no outbound DNS access. The repository CI workflow remains the authoritative Android build/test path on an Android-capable runner.


## Native AI

Backend-powered tools and AI features call the enV application API at `https://env-app.onrender.com` (`/api/backend/*` and `/api/ai/*`). The Render `env-media-processor` host is a downstream processor, not the mobile API gateway; using it as `ENV_API_BASE_URL` returns processor-level errors instead of reaching the application routes. Android accepts `-PENV_API_BASE_URL=...` and iOS uses the `ENV_API_BASE_URL` build setting to override the application origin for another deployment. Provider keys remain server-only and must never be put in a mobile build. Anonymous AI session cookies are stored locally so the server can apply the same per-session protections as the web client.
