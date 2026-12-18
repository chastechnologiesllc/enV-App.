# Adsterra Web advertising and access rollout

## Provider boundary

Adsterra is the only advertising provider used by enV Web. AdSense, AdMob and Google Ad Manager are not part of the current Web advertising rollout. Android and iOS retain optional native Google Mobile Ads/UMP integration code, but native ad requests, placements and rewarded-ad access remain disabled by their build flags. The native enV token-access gate is separate and remains available without enabling AdMob, GAM or UMP.

The supplied Web placements are:

| Web placement | Publisher placement ID | Use |
|---|---:|---|
| Responsive mobile 320x50 | 32202130 | Above the tool interface |
| Responsive desktop 728x90 | 32202131 | Above the tool interface |
| 300x250 banner | 32202127 | Below the tool interface |
| Native banner | 32202120 | Below the tool interface |
| Smartlink | `https://araplhn.org/4/ae13eae40d577a3e29863b4ca80a9f2e` | Discreet “Explore” link on eligible tool pages; URL-media output Download action also opens it on an explicit click |

Adsterra publicly offers banner, native, social-bar, popunder and Smartlink formats. The current enV rollout uses the supplied banner/native units and Smartlink URL; the Smartlink remains active with a small “Advertisement / Explore” presentation, while no popunder or social-bar script is enabled. https://adsterra.com/publishers/

## Placement and consent rules

- `VITE_ADSTERRA_ENABLED` controls Web ad loading. It is enabled only on the production Web deployment.
- A visitor's advertising choice is explicit and stored separately from optional analytics consent. No ad script is requested before advertising consent is granted.
- Placements load only on eligible active Web tool pages while the same-origin enV site is reachable. Home, the All tools directory, and Blog pages do not render these placements.
- AI, Studio, Labs/Sandbox and restricted sensitive topics remain excluded by the shared tool eligibility policy.
- Withdrawing advertising consent reloads the page so provider-installed scripts and listeners from the previous consent state are not reused.
- Smartlink remains a monetization placement and is available through a discreet, neutral “Explore” link. Its navigation is never attached to unrelated tool actions and occurs only when the visitor chooses the link. On URL-media downloader pages, pressing the result's Download output button opens the Smartlink in a new tab as a direct user-initiated action. The Smartlink is not a verified rewarded-video completion and never unlocks a tool or grants tokens. The old “Sponsored link / Visit sponsor offer” and explanatory prompt copy is not displayed.

## Mandatory Web tool access, ad blocking and token fallback

Every active Web tool is access-controlled. No public build flag can turn the Web gate off. An active tool is classified by the shared eligibility policy:

- **Ad-eligible tools:** a guest must grant optional advertising consent and enV must observe a visible third-party HTTP(S) frame inside an enV-owned Adsterra placement before the tool is mounted. If the visitor rejects advertising, has no stored consent, or the placement is blocked/unavailable, the tool stays locked and offers sign-up/sign-in. Creating an account moves the visitor to the signed-in token route; it does not grant free access.
- **Signed-in users on priced tools:** enV checks and reserves the server-approved token price first. A sufficient balance unlocks the tool through tokens. If the balance is insufficient, the visitor can buy enV tokens or explicitly enable the device-local advertising fallback. The fallback still requires separate optional advertising consent and a visible placement; an ad-blocking browser does not unlock the tool.
- **Signed-in users on eligible tools without an approved token price:** there is no token route to purchase for that tool yet. The visitor must explicitly enable advertising fallback, grant advertising consent, and pass the visible placement check. Otherwise the tool remains locked.
- **Ad-excluded active tools:** Studio, Labs, AI, World Lab, UI/UX Studio, premium/frontier and other tools excluded by the shared policy are token-only. They never fall back to ads and are never free simply because ads are unavailable. If a server-approved token price has not been assigned, the tool remains locked until one is approved.
- **Offline access:** only the selected, server-issued, signed and allowlisted offline token allowance can unlock an eligible offline tool. No ad or free offline bypass is introduced.

While access is pending or blocked, the tool component and its AI execution panel are not mounted. Standard clicks, form submissions, file selections and drops are also checked at the ToolShell boundary. An ad-backed unlock is revoked if the frame disappears or becomes hidden, and visibility is rechecked before execution.

The iframe check is a practical blocker signal, not proof of a billable impression or a completed rewarded ad. Browser same-origin isolation prevents enV from reading the contents of a third-party iframe, so a sophisticated blocker that leaves a visible iframe shell while blocking its internal creative cannot be detected with certainty. enV does not treat iframe visibility, script load, clicks or Smartlink opens as rewarded completion or token-credit evidence.

## Native Android and iOS pre-launch posture

Android remains Kotlin and iOS remains Swift. AdMob / Google Mobile Ads and UMP remain optional native provider integrations, but are disabled in current builds:
- Android ENV_ADS_ENABLED and ENV_ADS_PRIVACY_CONFIGURED default to false; no production banner unit or rewarded GAM path is enabled.
- iOS Debug and Release build settings keep ENV_ADS_ENABLED = NO and ENV_ADS_PRIVACY_CONFIGURED = NO; banner and rewarded unit settings remain empty.
- Native AdMob remains disabled. No AdMob or Google rewarded ad is requested while those settings remain false. Do not enable them as part of the Adsterra Web rollout.

The native token-access gate is independent from AdMob. Android and iOS gate the same reviewed, cross-platform local-tool cohort using native UI and the shared offline eligibility registry. When online, the user signs in and pairs the device with the enV Wallet, the server checks the exact approved tool price, the user confirms the reservation, and the native execution callback settles successful runs or releases failed/cancelled runs. When AdMob is disabled, the native gate offers token access; it does not wait for UMP, a GAM rewarded path, or an AdMob banner.

Offline execution remains a separate signed-allowance flow. Production offline allowance issuance and spending remain fail-closed pending independent device-integrity, pricing, and finalization reviews. Adsterra scripts and Smartlink URLs are Web-only and must never be copied into Kotlin or Swift.

## Publisher-side release requirement

The exact Adsterra authorized-seller/ads.txt record must be copied from the publisher account's own dashboard. It is not derivable from the zone or placement IDs and must not be fabricated. Until the exact line is available, `public/ads.txt` contains an instruction comment rather than a guessed seller record.
