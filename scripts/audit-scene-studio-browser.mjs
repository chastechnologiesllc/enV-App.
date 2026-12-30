#!/usr/bin/env node
/**
 * End-to-end acceptance for the current Scene Studio composer, voice download,
 * single-card shimmer build, result player, export and scene review.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const origin = (process.env.EN_V_BROWSER_AUDIT_BASE_URL || "http://127.0.0.1:8080").replace(/\/$/, "");
const output = resolve(process.env.ENV_SCENE_STUDIO_AUDIT_DIR || "artifacts/scene-studio-browser-audit");
const route = "/tools/video/scene-studio";
const prompt = 'A girl walks past a tree. The girl says "Hello there." Make it a 3D realistic scene, 2 seconds.';
const report = {
  runAt: new Date().toISOString(),
  origin,
  route,
  prompt,
  checks: [],
  glbResponses: [],
  failedGlbRequests: [],
  voiceRequests: [],
  voiceNetworkErrors: [],
  voiceHttpErrors: [],
  consoleErrors: [],
  voiceFailureDetails: null,
  pageErrors: [],
};
let browser;
let page;
let exitCode = 0;
// Phonon voice files in gradium/phonon-voices (see src/lib/scene-studio/voice-phonon.ts).
const ZOEY_FILE = "NbpkqMVS3CJeq2j8.safetensors";
const EASTON_FILE = "LMDIYE0Oa377Qh6Z.safetensors";
const MICAH_FILE = "40QrMVgAxFiUnP9f.safetensors";
const MAEVE_FILE = "6PWnV0Nq4wu7RVBT.safetensors";

// First-run setup is explicit and installs the two Phonon defaults (Zoey, Easton); other voices are manual.
// Video rendering must never initiate optional catalogue downloads.
const engineSource = await readFile(new URL("../src/components/engines/scene-studio-engine.tsx", import.meta.url), "utf8");
const voiceUiSource = await readFile(new URL("../src/components/engines/scene-studio-voice.tsx", import.meta.url), "utf8");
const backendSource = await readFile(new URL("../src/lib/scene-studio/voice-phonon-backend.ts", import.meta.url), "utf8");
const buildPanelStart = engineSource.indexOf("function SceneBuildPanel");
const buildPanelEnd = engineSource.indexOf("// ---- the screen", buildPanelStart);
assert.ok(buildPanelStart >= 0 && buildPanelEnd > buildPanelStart, "the SceneBuildPanel source block must be locatable");
const buildPanelSource = engineSource.slice(buildPanelStart, buildPanelEnd);
assert.match(backendSource, /voices:\s*\[\s*\.\.\.DEFAULT_SCENE_PHONON_VOICES\s*\]/,
  "first-run install must preload only the two default voices");
assert.doesNotMatch(buildPanelSource, /preloadVoiceCatalogue|prepareForScene|downloadVoice/,
  "video rendering must not download or warm voice packs");
assert.match(engineSource, /await voiceController\.ensureVoicePrepared\(selectedVoice\)/,
  "the input-screen build action must wait for the selected voice to be prepared");
assert.match(engineSource, /await voiceController\.prepareForScene\(/,
  "scene voice preparation must finish before navigating to the video build");
assert.match(voiceUiSource, /await controller\.downloadVoice\(selectedVoice\)/,
  "optional voices may download only through the explicit Download control");
assert.match(voiceUiSource, /disabled=\{testing \|\| downloadingVoice \|\| !selectedVoiceReady\}/,
  "the optional voice Test button must remain disabled until that voice is downloaded");

function record(name, detail) {
  report.checks.push({ name, status: "pass", detail });
  console.log("PASS: " + name + " — " + detail);
}

function isCatalogueGlb(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "raw.githubusercontent.com" &&
      parsed.pathname.includes("/training/data/env-assets/converted/") &&
      /\.glb$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isVoiceRequest(url) {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.toLowerCase();
    const filename = pathname.split("/").pop() || "";
    // Track the Phonon runtime's WebAssembly and the downloadable model and voice
    // payloads, not the local TypeScript modules that drive them.
    return /\.(?:gguf|safetensors|wasm)$/i.test(filename) &&
      (
        pathname.includes("/models/voice/phonon-tts-") ||
        pathname.includes("/voices/") ||
        filename.endsWith(".gguf") ||
        filename.endsWith(".safetensors")
      );
  } catch {
    return false;
  }
}

try {
  await mkdir(output, { recursive: true });
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ["--no-sandbox", "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
    serviceWorkers: "block",
  });
  page = await context.newPage();
  if (process.env.SCENE_STUDIO_CI_ACCESS_FIXTURE === "1") {
    // CI uses a synthetic authenticated user and a synthetic, approved billing
    // response. These routes exist only in this Playwright page; production
    // auth, pricing, reservation and access-gate code remain enabled and intact.
    const now = new Date().toISOString();
    const userId = "scene-studio-ci-user";
    const sessionId = "scene-studio-ci-session";
    const reservationId = "scene-studio-ci-reservation";
    await page.route("**/api/auth/get-session*", async (requestRoute) => {
      if (requestRoute.request().method() !== "GET") return requestRoute.continue();
      await requestRoute.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          session: {
            id: sessionId,
            token: "scene-studio-ci-session-token",
            userId,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            createdAt: now,
            updatedAt: now,
          },
          user: {
            id: userId,
            name: "Scene Studio CI",
            email: "scene-studio-ci@example.invalid",
            emailVerified: true,
            createdAt: now,
            updatedAt: now,
          },
        }),
      });
    });
    await page.route("**/api/billing/tool-access", async (requestRoute) => {
      const request = requestRoute.request();
      if (request.method() !== "POST") return requestRoute.continue();
      let payload;
      try {
        payload = request.postDataJSON();
      } catch {
        return requestRoute.fulfill({ status: 400, json: { ok: false, error: "INVALID_TEST_FIXTURE_REQUEST" } });
      }
      const approvedSceneStudioRequest = payload?.toolId === "scene-studio" && (
        (payload.action === "reserve" && typeof payload.sessionId === "string") ||
        (["settle", "release"].includes(payload.action) && payload.reservationId === reservationId)
      );
      if (!approvedSceneStudioRequest) {
        return requestRoute.fulfill({ status: 403, json: { ok: false, error: "TEST_FIXTURE_DENIED" } });
      }
      return requestRoute.fulfill({
        status: 200,
        json: payload.action === "reserve"
          ? { ok: true, data: { reservationId, reservedTokens: 1, unitLabel: "test run" } }
          : { ok: true, data: { reservationId, status: payload.action === "settle" ? "settled" : "released" } },
      });
    });
  }
  page.setDefaultTimeout(45000);

  const glbTasks = [];
  const defaultVoiceAssets = new Set();
  let resolveDefaultVoiceAssets;
  const defaultVoiceAssetsStarted = new Promise((resolve) => { resolveDefaultVoiceAssets = resolve; });
  page.on("request", (request) => {
    if (!isVoiceRequest(request.url())) return;
    const url = request.url();
    report.voiceRequests.push({ url, resourceType: request.resourceType() });
    if (url.includes("model.q8.gguf")) defaultVoiceAssets.add("model");
    if (url.includes(ZOEY_FILE)) defaultVoiceAssets.add("female");
    if (url.includes(EASTON_FILE)) defaultVoiceAssets.add("male");
    if (["model", "female", "male"].every((asset) => defaultVoiceAssets.has(asset))) {
      resolveDefaultVoiceAssets(true);
    }
  });
  page.on("pageerror", (error) => report.pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") report.consoleErrors.push(message.text());
  });
  page.on("requestfailed", (request) => {
    const failure = {
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType(),
      error: request.failure()?.errorText || "request failed",
    };
    if (isVoiceRequest(request.url())) report.voiceNetworkErrors.push(failure);
    if (isCatalogueGlb(request.url())) {
      report.failedGlbRequests.push({ url: request.url(), error: failure.error });
    }
  });
  page.on("response", (response) => {
    if (isVoiceRequest(response.url()) && response.status() >= 400) {
      report.voiceHttpErrors.push({
        url: response.url(),
        status: response.status(),
        statusText: response.statusText(),
      });
    }
    if (!isCatalogueGlb(response.url())) return;
    glbTasks.push((async () => {
      try {
        const bytes = await response.body();
        const entry = {
          url: response.url(),
          status: response.status(),
          bytes: bytes.length,
          magic: bytes.subarray(0, 4).toString("ascii"),
          version: bytes.length >= 12 ? bytes.readUInt32LE(4) : 0,
        };
        report.glbResponses.push(entry);
        return entry;
      } catch (error) {
        const inspectorBodyError = error instanceof Error ? error.message : String(error);
        try {
          const independent = await fetch(response.url(), { cache: "no-store", signal: AbortSignal.timeout(60000) });
          if (!independent.ok) throw new Error("independent GLB re-check returned HTTP " + independent.status);
          const bytes = Buffer.from(await independent.arrayBuffer());
          const entry = {
            url: response.url(),
            status: response.status(),
            recheckStatus: independent.status,
            bytes: bytes.length,
            magic: bytes.subarray(0, 4).toString("ascii"),
            version: bytes.length >= 12 ? bytes.readUInt32LE(4) : 0,
            bodySource: "independent-url-recheck",
            inspectorBodyError,
          };
          report.glbResponses.push(entry);
          return entry;
        } catch (recheckError) {
          const entry = {
            url: response.url(),
            status: response.status(),
            error: inspectorBodyError,
            independentRecheckError: recheckError instanceof Error ? recheckError.message : String(recheckError),
          };
          report.glbResponses.push(entry);
          return entry;
        }
      }
    })());
  });

  await page.goto(origin + route, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => {
    const panel = document.querySelector('[role="dialog"][aria-label="Cookie preferences"]');
    try { return panel !== null || localStorage.getItem("env.cookie-preferences.seen.v3") === "1"; }
    catch { return panel !== null; }
  }, null, { timeout: 10000 });
  const cookiePreferences = page.getByRole("dialog", { name: "Cookie preferences" });
  if (await cookiePreferences.count()) {
    await cookiePreferences.getByRole("button", { name: "Reject optional", exact: true }).click();
    await cookiePreferences.waitFor({ state: "hidden", timeout: 5000 });
  }
  await page.waitForFunction(() =>
    document.documentElement.dataset.envToolHydrated === "scene-studio" ||
    document.querySelector('[aria-label="Tool access required"]') !== null,
  null, { timeout: 30000 });
  const accessDialog = page.getByRole("dialog", { name: "Tool access required" });
  if (await accessDialog.count()) {
    throw new Error("Scene Studio acceptance is blocked by the mandatory tool-access gate. Configure an authorized CI browser fixture/session and approved billing response; do not disable the production gate.");
  }
  const composer = page.locator('section[aria-label="Scene input"]');
  const installDialog = composer.getByRole("dialog", { name: "Download all dependencies" });
  await installDialog.waitFor({ state: "visible", timeout: 120000 });
  const installRect = await installDialog.boundingBox();
  assert.ok(installRect && installRect.width > 0, "the first-run popup must use compact composer dimensions");
  await page.waitForTimeout(700);
  assert.equal(report.voiceRequests.length, 0, "opening Scene Studio must not download model or voice files before Install");
  record("First-run dependency popup", "popup appears and network requests wait for Install");
  await installDialog.getByRole("button", { name: "Install", exact: true }).click();
  const dependenciesStarted = await Promise.race([
    defaultVoiceAssetsStarted,
    new Promise((resolve) => setTimeout(() => resolve(false), 600000)),
  ]);
  assert.equal(dependenciesStarted, true, "Install downloads the q8 model and the two default voices");
  const testDialog = composer.getByRole("dialog", { name: "Test voice" });
  await testDialog.waitFor({ state: "visible", timeout: 600000 });
  await testDialog.getByRole("button", { name: "Test voice", exact: true }).click();
  await testDialog.getByText("Played", { exact: true }).waitFor({ state: "visible", timeout: 180000 });
  await testDialog.getByRole("button", { name: "Continue", exact: true }).click();
  record("First-run audible voice test", "Zoey generated and played a non-silent sample before continuing");
  const input = page.locator("#scene-studio-input");
  await input.waitFor({ state: "visible", timeout: 120000 });
  await page.waitForFunction(() => {
    const field = document.querySelector("#scene-studio-input");
    return field instanceof HTMLTextAreaElement && Object.keys(field).some((key) => key.startsWith("__reactProps$"));
  }, null, { timeout: 45000 });

  assert.equal(await composer.locator("textarea").count(), 1, "JSON and description must share one textarea");
  assert.equal(await page.getByText("Local Director", { exact: true }).count(), 0, "the Local Director label must not appear");
  assert.equal(await composer.locator("textarea").evaluate((field) => getComputedStyle(field).resize), "none", "the text area resize grip must be disabled");
  const inputStyle = await input.evaluate((field) => {
    const style = getComputedStyle(field);
    return { radius: style.borderRadius, shadow: style.boxShadow };
  });
  assert.equal(inputStyle.radius, "0px", "the input must not draw another rounded rectangle inside the Scene Studio card");
  assert.ok(
    inputStyle.shadow === "none" ||
      /^rgba\(0, 0, 0, 0\)\s+0px 0px 0px 0px(?:,\s*rgba\(0, 0, 0, 0\)\s+0px 0px 0px 0px)*$/.test(inputStyle.shadow),
    "the input must not draw a second inset card shadow",
  );
  assert.equal(await composer.getByText("Scene", { exact: true }).count(), 0, "the redundant Scene subheading must be removed");

  const addButton = composer.getByRole("button", { name: "Add files, photos, examples or project settings" });
  const expandButton = composer.getByRole("button", { name: "Preview your scene text" });
  const micButton = composer.getByRole("button", { name: "Voice and built-in sounds" });
  const buildButton = composer.getByRole("button", { name: "Build video from this scene" });
  for (const control of [addButton, expandButton, micButton, buildButton]) {
    assert.equal(await control.evaluate((element) => element.closest('section[aria-label="Scene input"]') !== null), true,
      "the plus, expand, microphone and build controls must be inside the same scene card");
  }
  // Anchor geometry to the actual toolbar row that owns the + button. A broad class selector
  // can match nested layout rows and make the overlap check compare the popup to the wrong box.
  const toolbar = addButton.locator("xpath=..");
  assert.ok(await toolbar.count() > 0, "the toolbar must be inside the composer without a dividing border");
  assert.equal(await toolbar.evaluate((element) => element.className.includes("border-t")), false, "there must be no separator above the toolbar");
  const addRect = await addButton.boundingBox();
  assert.ok(addRect && addRect.width >= 48 && addRect.height >= 48, "the plus button must keep a 48px touch target while the other controls stay compact");
  record("Single composer and larger controls", "one JSON-or-prompt field; +, expand, mic and build inside one card");
  await page.screenshot({ path: resolve(output, "scene-studio-composer.png"), fullPage: true, animations: "disabled" });

  // The add menu must open centrally over the composer and dismiss when tapping outside.
  await addButton.click();
  const addDialog = composer.getByRole("dialog", { name: "Add to scene" });
  await addDialog.waitFor({ state: "visible" });
  const popupArea = composer.locator("[data-scene-studio-popup-area='true']");
  const popupAreaRect = await popupArea.boundingBox();
  const dialogRect = await addDialog.boundingBox();
  const toolbarRect = await toolbar.boundingBox();
  const controlRects = await Promise.all([addButton, expandButton, micButton, buildButton].map((control) => control.boundingBox()));
  assert.ok(popupAreaRect && dialogRect && toolbarRect && controlRects.every(Boolean), "the centred add dialog and every toolbar control must have measurable geometry");
  assert.ok(Math.abs((dialogRect.x + dialogRect.width / 2) - (popupAreaRect.x + popupAreaRect.width / 2)) < 4, "the add popup must be centred horizontally in the Scene Studio editor area");
  assert.ok(Math.abs((dialogRect.y + dialogRect.height / 2) - (popupAreaRect.y + popupAreaRect.height / 2)) < 4, "the add popup must be centred vertically in the Scene Studio editor area");
  const firstToolbarControlTop = Math.min(...controlRects.map((rect) => rect.y));
  const dialogBottom = dialogRect.y + dialogRect.height;
  assert.ok(
    dialogBottom < firstToolbarControlTop,
    `the add popup must not cover the +, preview, voice or build controls (dialog bottom=${dialogBottom.toFixed(1)}px; first control top=${firstToolbarControlTop.toFixed(1)}px; toolbar top=${toolbarRect.y.toFixed(1)}px)`,
  );
  await addDialog.screenshot({ path: resolve(output, "scene-studio-add-popup.png"), animations: "disabled" });

  const instructionsDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
  await addDialog.getByRole("button", { name: "Download AI instructions (.txt)", exact: true }).click();
  const instructionsDownload = await instructionsDownloadPromise;
  assert.equal(instructionsDownload.suggestedFilename(), "scene-studio-ai-instructions.txt",
    "the AI instructions action must download a clearly named TXT file");
  const instructionBytes = await readFile(await instructionsDownload.path());
  assert.ok(instructionBytes.length > 2000, "the downloaded AI instructions file must contain the full guide");
  const instructionText = instructionBytes.toString("utf8");
  assert.match(instructionText, /You turn a description into ONE scene for Scene Studio/,
    "the TXT file must contain the current quick-start instructions");
  assert.match(instructionText, /THREE INDEPENDENT SPATIAL MODES/,
    "the TXT file must include the dimension guidance");
  assert.match(instructionText, /ASSETS YOU MAY USE/,
    "the TXT file must include the current asset guidance");
  record("Download AI instructions as TXT", instructionsDownload.suggestedFilename() + " (" + instructionBytes.length + " bytes)");

  // Click the unobstructed lower-right part of the real backdrop with the mouse directly.
  // Locator.click() auto-scrolls the overlay and can place its target under the sticky app header.
  await page.mouse.click(popupAreaRect.x + popupAreaRect.width - 24, popupAreaRect.y + popupAreaRect.height / 2);
  await addDialog.waitFor({ state: "hidden" });
  record("Centred add popup and outside dismissal", "menu is centred on the composer and closes on outside tap");

  await expandButton.click();
  const previewDialog = composer.getByRole("dialog", { name: "Preview" });
  await previewDialog.waitFor({ state: "visible" });
  const previewDialogRect = await previewDialog.boundingBox();
  const previewAreaRect = await popupArea.boundingBox();
  const toolbarRectForPreview = await toolbar.boundingBox();
  assert.ok(previewDialogRect && previewAreaRect && toolbarRectForPreview, "the preview popup and toolbar must have measurable geometry");
  assert.ok(Math.abs((previewDialogRect.x + previewDialogRect.width / 2) - (previewAreaRect.x + previewAreaRect.width / 2)) < 4,
    "the expand preview must be centred horizontally in the Scene Studio editor area");
  assert.ok(Math.abs((previewDialogRect.y + previewDialogRect.height / 2) - (previewAreaRect.y + previewAreaRect.height / 2)) < 4,
    "the expand preview must be centred vertically in the Scene Studio editor area");
  const previewDialogBottom = previewDialogRect.y + previewDialogRect.height;
  assert.ok(previewDialogBottom < toolbarRectForPreview.y, "the preview popup must not cover the toolbar controls");
  await page.mouse.click(previewAreaRect.x + previewAreaRect.width - 24, previewAreaRect.y + previewAreaRect.height / 2);
  await previewDialog.waitFor({ state: "hidden" });
  record("Centred expand preview and outside dismissal", "preview opens in the composer centre and closes on outside tap");

  // Installation and audible first-run test complete before optional voice controls open.
  await micButton.click();
  const voiceDialog = composer.getByRole("dialog", { name: "Voice" });
  await voiceDialog.waitFor({ state: "visible" });
  const voiceSelect = voiceDialog.locator("#scene-studio-voice");
  await voiceSelect.waitFor({ state: "visible" });
  assert.equal(await voiceDialog.getByText(/^Browse all \d+ voices$/).count(), 0,
    "the duplicate expanded voice list must be removed");
  assert.equal(await voiceSelect.locator("option").count(), 38,
    "all 37 voices must remain available through the single compact selector");
  const voiceDialogBox = await voiceDialog.boundingBox();
  const voiceSelectBox = await voiceSelect.boundingBox();
  assert.ok(voiceDialogBox && voiceSelectBox, "the voice dialog and selector must have measurable geometry");
  assert.ok(voiceSelectBox.height <= 40, "the voice selector must remain compact");
  assert.ok(voiceSelectBox.x >= voiceDialogBox.x && voiceSelectBox.x + voiceSelectBox.width <= voiceDialogBox.x + voiceDialogBox.width,
    "the compact voice selector must stay inside the Scene Studio card");
  record("Compact single voice selector", "one 36px selector contains Automatic and all 37 voices; duplicate list removed");
  const voiceStatus = voiceDialog.getByRole("status");
  await page.waitForFunction(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="Voice and sounds"]');
    const status = dialog?.querySelector('[role="status"]')?.textContent?.trim();
    return status === "Ready" || status === "Failed" || status === "Unavailable";
  }, null, { timeout: 600000 });
  const statusText = (await voiceStatus.innerText()).trim();
  if (statusText === "Ready") {
    const startupVoicePackFiles = [...new Set(report.voiceRequests.flatMap((request) => {
      try {
        const filename = new URL(request.url).pathname.split("/").pop() || "";
        return /^.+\.safetensors$/i.test(filename) ? [filename] : [];
      } catch {
        return [];
      }
    }))].sort();
    assert.deepEqual(startupVoicePackFiles, [EASTON_FILE, ZOEY_FILE].sort(),
      "only the two default voices may be downloaded automatically");
    record("Single automatic voice pack", startupVoicePackFiles.join(", ") + "; remaining voices remain manual");
  }
  if (statusText !== "Ready") {
    const disclosure = voiceDialog.locator("details");
    if (await disclosure.count()) {
      await disclosure.locator("summary").click();
      await disclosure.locator("p").waitFor({ state: "visible" });
    }
    report.voiceFailureDetails = (await disclosure.innerText().catch(() => statusText)).trim();
    const diagnostics = {
      detail: report.voiceFailureDetails,
      failedRequests: report.voiceNetworkErrors,
      httpErrors: report.voiceHttpErrors,
      consoleErrors: report.consoleErrors.slice(-20),
      pageErrors: report.pageErrors.slice(-20),
    };
    throw new Error("Scene Studio voice download did not become ready: " + JSON.stringify(diagnostics));
  }
  const testVoiceButton = voiceDialog.getByRole("button", { name: "Test", exact: true });
  await testVoiceButton.click();
  await voiceDialog.getByText("Played", { exact: true }).waitFor({ state: "visible", timeout: 180000 });
  record("Default voice synthesis and playback", "the automatically prepared voice generated non-silent samples and completed browser audio playback");

  await voiceSelect.selectOption("micah");
  const maleDownload = voiceDialog.getByRole("button", { name: "Download", exact: true });
  await maleDownload.waitFor({ state: "visible", timeout: 15000 });
  await maleDownload.click();
  await voiceDialog.getByText("Voice downloaded and synthesis verified. You can test it now.", { exact: true }).waitFor({ state: "visible", timeout: 180000 });
  assert.ok(report.voiceRequests.some((request) => {
    try { return new URL(request.url).pathname.endsWith("/" + MICAH_FILE); } catch { return false; }
  }), "Micah is downloaded only after explicit Download");
  await voiceDialog.getByRole("button", { name: "Test", exact: true }).click();
  await voiceDialog.getByText("Played", { exact: true }).waitFor({ state: "visible", timeout: 180000 });
  record("Optional male voice manual download and playback", "Micah stays optional and passes playback after Download");

  await voiceSelect.selectOption("maeve");
  const optionalDownload = voiceDialog.getByRole("button", { name: "Download", exact: true });
  await optionalDownload.waitFor({ state: "visible", timeout: 15000 });
  await optionalDownload.click();
  await voiceDialog.getByText("Voice downloaded and synthesis verified. You can test it now.", { exact: true })
    .waitFor({ state: "visible", timeout: 180000 });
  assert.ok(report.voiceRequests.some((request) => {
    try { return new URL(request.url).pathname.endsWith("/" + MAEVE_FILE); } catch { return false; }
  }), "the optional voice pack must download only after the explicit Download action");
  await voiceDialog.getByRole("button", { name: "Test", exact: true }).click();
  await voiceDialog.getByText("Played", { exact: true }).waitFor({ state: "visible", timeout: 180000 });
  record("Optional voice manual download and playback", "an alternate voice stayed manual and passed playback after Download");

  await voiceSelect.selectOption("auto");

  await page.getByRole("button", { name: "Close menu" }).click();
  await input.fill(prompt);
  await page.waitForFunction((expected) => {
    const field = document.querySelector("#scene-studio-input");
    const button = [...document.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === "Build video from this scene");
    return field instanceof HTMLTextAreaElement && field.value === expected && button instanceof HTMLButtonElement && !button.disabled;
  }, prompt, { timeout: 15000 });

  await buildButton.click();
  const buildTitle = page.getByRole("heading", { name: "Scene Studio", exact: true, level: 1 });
  await buildTitle.waitFor({ state: "visible", timeout: 30000 });
  const buildCard = page.locator('section[aria-label="Scene Studio build"]');
  await buildCard.waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await page.getByText("Your scene is rendered on this device.", { exact: true }).count(), 0, "the build page subtitle must be removed");
  assert.equal(await page.getByText("Your video is ready", { exact: true }).count(), 0, "the right-side success heading must be removed");
  assert.equal(await page.locator('section[aria-label="Video build progress"]').count(), 0, "there must not be a separate progress card");
  assert.equal(await page.locator('section[aria-label="Preview"]').count(), 0, "there must not be a separate live preview card");

  const shimmer = buildCard.locator(".env-scene-shimmer");
  await shimmer.waitFor({ state: "visible", timeout: 30000 });
  const progress = shimmer.getByRole("progressbar", { name: "Video build progress" });
  await progress.waitFor({ state: "visible", timeout: 30000 });
  const frameRect = await shimmer.evaluate((element) => element.getBoundingClientRect().toJSON());
  const cardRectAfterBuild = await buildCard.boundingBox();
  assert.ok(cardRectAfterBuild && frameRect.width > 0 && frameRect.height > 0, "the shimmer frame must render");
  assert.ok(frameRect.width > frameRect.height, "the requested 16:9-ish scene should display a landscape shimmer");
  const progressRect = await progress.evaluate((element) => element.getBoundingClientRect().toJSON());
  assert.ok(progressRect && progressRect.right >= frameRect.right - 34 && progressRect.right <= frameRect.right + 1,
    "the percentage must sit at the shimmer's right edge");
  assert.ok(progressRect.bottom >= frameRect.bottom - 36 && progressRect.bottom <= frameRect.bottom + 1,
    "the percentage must sit at the shimmer's bottom edge");
  record("Single-card shimmer progress", "ratio-locked shimmer and percentage in its bottom-right corner");

  const screenshot = resolve(output, "scene-studio-build.png");
  await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" });

  const video = buildCard.locator("video[aria-label='Scene video']");
  const retryBuild = buildCard.getByRole("button", { name: "Retry", exact: true });
  const buildOutcome = await Promise.race([
    video.waitFor({ state: "visible", timeout: 600000 }).then(() => "video"),
    retryBuild.waitFor({ state: "visible", timeout: 600000 }).then(() => "failed"),
  ]);
  if (buildOutcome === "failed") {
    const details = buildCard.locator("details").last();
    const summary = details.locator("summary");
    if (await summary.count()) await summary.click();
    const message = await details.locator("p").innerText().catch(() => "The build failed without exposing a diagnostic message.");
    report.sceneBuildError = message;
    throw new Error("Scene video build failed: " + message);
  }
  await page.waitForFunction(() => {
    const element = document.querySelector('section[aria-label="Scene Studio build"] video');
    return element instanceof HTMLVideoElement && element.readyState >= 1 &&
      Number.isFinite(element.duration) && element.duration > 0;
  }, null, { timeout: 120000 });

  const videoInfo = await video.evaluate(async (element) => {
    const response = await fetch(element.currentSrc);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const parent = element.parentElement;
    const frame = parent?.getBoundingClientRect();
    return {
      src: element.currentSrc,
      duration: element.duration,
      width: element.videoWidth,
      height: element.videoHeight,
      bytes: bytes.length,
      container: String.fromCharCode(...bytes.subarray(4, 8)),
      displayedRatio: frame ? frame.width / frame.height : 0,
      videoRatio: element.videoWidth / element.videoHeight,
      audioSampleEntry: (() => {
        const body = new TextDecoder("latin1").decode(bytes);
        return body.includes("mp4a") ? "aac" : body.includes("Opus") ? "opus" : null;
      })(),
    };
  });
  assert.ok(videoInfo.src.startsWith("blob:"), "the app must produce a local video output");
  assert.ok(videoInfo.bytes > 1000, "the MP4 output must contain encoded data");
  assert.equal(videoInfo.container, "ftyp", "the exported file must be an MP4 container");
  assert.ok(Math.abs(videoInfo.displayedRatio - videoInfo.videoRatio) < 0.03, "the completed video must keep the scene's exact aspect ratio");
  assert.ok(videoInfo.audioSampleEntry === "aac" || videoInfo.audioSampleEntry === "opus", "the exported MP4 must contain synthesized dialogue audio");
  assert.equal(report.failedGlbRequests.length, 0, "catalogue GLB requests must not fail");
  const responses = await Promise.all(glbTasks);
  assert.ok(responses.length >= 2, "the renderer must request catalogue GLB assets used by this scene");
  for (const response of responses) {
    assert.equal(response.status, 200, "catalogue GLB must download successfully");
    if (response.recheckStatus !== undefined) assert.equal(response.recheckStatus, 200, "GLB must pass independent URL re-check");
    assert.equal(response.magic, "glTF", "catalogue asset must be a GLB file");
    assert.equal(response.version, 2, "catalogue asset must be GLB 2.0");
  }
  record("Rendered scene video", JSON.stringify(videoInfo));

  assert.equal(await buildCard.getByRole("heading", { name: "Scene review" }).count(), 1, "Scene Review must be in the same build card");
  assert.equal(await buildCard.locator("details").count() > 0, true, "review notes, warnings and silence notices must be in a collapsible folder");
  // Query the accessible controls, not a Tailwind min-height class that can change with layout tuning.
  // The build card keeps the video controls, review panel and export action together.
  const playButton = buildCard.getByRole("button", { name: "Play video", exact: true });
  const exportButton = buildCard.getByRole("button", { name: "Export", exact: true });
  await playButton.waitFor({ state: "visible" });
  assert.equal(await exportButton.count(), 1, "Export must sit beside the player controls");
  await playButton.click();
  await buildCard.getByRole("button", { name: "Pause video", exact: true }).waitFor({ state: "visible" });

  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await exportButton.click();
  const download = await downloadPromise;
  const bytes = await readFile(await download.path());
  assert.match(download.suggestedFilename(), /\.mp4$/i, "the export action must download MP4");
  assert.ok(bytes.length > 1000, "the downloaded MP4 must not be empty");
  assert.equal(bytes.subarray(4, 8).toString("ascii"), "ftyp", "the downloaded file must retain the MP4 container");
  await writeFile(resolve(output, "scene-studio-export.mp4"), bytes);
  record("Player controls, review folder and Export", download.suggestedFilename() + " (" + bytes.length + " bytes)");

  await page.getByRole("button", { name: "Back" }).click();
  await input.waitFor({ state: "visible", timeout: 30000 });
  const sceneAfterBack = JSON.parse(await input.inputValue());
  assert.equal(sceneAfterBack.look?.dimension, "3d", "the Director must preserve the requested 3D dimension");
  assert.equal(sceneAfterBack.look?.preset, "realistic", "the Director must preserve the requested realistic look");
  const girlAfterBack = sceneAfterBack.objects.find((object) => object.id === "girl");
  const treeAfterBack = sceneAfterBack.objects.find((object) => object.id === "tree");
  assert.equal(girlAfterBack?.type, "character", "the girl must be a built-in character object");
  assert.equal(girlAfterBack?.asset, undefined, "a person must not resolve to a human library model");
  assert.ok(treeAfterBack?.asset?.startsWith("library/"), "the tree must resolve to a catalogue GLB");
  assert.equal(sceneAfterBack.dialogue?.length, 1, "the Director must preserve the spoken line");
  assert.match(sceneAfterBack.dialogue[0].text, /hello there/i);
  record("Director prompt mapping", "single input produced a realistic 3D scene with a built-in character, catalogue scenery and dialogue");

  assert.equal(report.pageErrors.length, 0, "Scene Studio must not throw JavaScript errors: " + report.pageErrors.join("; "));
  record("Browser runtime errors", "none");
} catch (error) {
  exitCode = 1;
  report.error = error instanceof Error ? error.stack || error.message : String(error);
  console.error("FAIL: Scene Studio browser acceptance — " + report.error);
  if (page) {
    await page.screenshot({ path: resolve(output, "scene-studio-failure.png"), fullPage: true, animations: "disabled" }).catch(() => {});
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  report.finishedAt = new Date().toISOString();
  report.result = exitCode === 0 ? "pass" : "fail";
  await writeFile(resolve(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}

process.exitCode = exitCode;
