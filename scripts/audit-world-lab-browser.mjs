import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = (process.env.ENV_WORLD_LAB_AUDIT_ORIGIN || "http://127.0.0.1:8080").replace(/\/+$/, "");
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  const route = await page.goto(origin + "/tools/developer/the-world-lab", {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  assert.ok(route?.ok(), "World Lab route should respond successfully");
  await page.getByRole("heading", { name: "The World Lab is under production", exact: true })
    .waitFor({ state: "visible", timeout: 30000 });
  await page.getByRole("link", { name: "Back to tools", exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.locator(".wl-studio").count(), 0,
    "The World Lab workspace must not mount before production release");

  const dialog = page.getByRole("dialog");
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(viewport);
    const bounds = await dialog.boundingBox();
    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 &&
      bounds.x + bounds.width <= viewport.width + 1 &&
      bounds.y + bounds.height <= viewport.height + 1,
    `World Lab production notice must fit the ${viewport.width}px viewport`);
    assert.ok(documentWidth <= viewport.width + 3,
      "World Lab production notice must not cause horizontal overflow");
  }

  const listing = await page.goto(origin + "/tools", {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  assert.ok(listing?.ok(), "All Tools route should respond successfully");
  await page.getByRole("heading", { name: "All tools", exact: true })
    .waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await page.getByText("Filter and sort", { exact: true }).count(), 0,
    "All Tools must not render the removed filter/sort card");

  await page.goto(origin + "/tools?q=world%20lab", {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.getByText("The World Lab", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  await page.getByText("Under production", { exact: true }).waitFor({ state: "visible", timeout: 30000 });

  await page.goto(origin + "/tools", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByRole("heading", { name: "All tools", exact: true })
    .waitFor({ state: "visible", timeout: 30000 });
  const search = page.getByRole("combobox", { name: "Search tools" });
  await search.fill("world lab");
  const worldSuggestion = page.getByRole("option").filter({ hasText: "The World Lab" });
  await worldSuggestion.waitFor({ state: "visible", timeout: 30000 });
  await worldSuggestion.click();
  await page.getByRole("heading", { name: "The World Lab is under production", exact: true })
    .waitFor({ state: "visible", timeout: 30000 });

  assert.deepEqual(pageErrors, [], "No unhandled browser page errors");
  console.log("WORLD_LAB_PRODUCTION_GATE_PASS: route blocked, World Lab retained in All Tools and autocomplete, production dialog responsive, filter/sort card removed.");
} finally {
  await context.close();
  await browser.close();
}
