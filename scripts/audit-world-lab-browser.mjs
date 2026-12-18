import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = (process.env.ENV_WORLD_LAB_AUDIT_ORIGIN || "http://127.0.0.1:8080").replace(/\/+$/, "");
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  const restrictedRoutes = [
    { path: "/tools/developer/the-world-lab", name: "The World Lab" },
    { path: "/tools/design/smartphone-prototype-lab", name: "Smartphone Prototype Lab" },
  ];

  for (const tool of restrictedRoutes) {
    const response = await page.goto(origin + tool.path, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.ok(response?.ok(), `${tool.name} route should respond successfully`);
    await page.getByRole("heading", {
      name: `${tool.name} is under production`,
      exact: true,
    }).waitFor({ state: "visible", timeout: 30000 });
    await page.getByRole("link", { name: "Back to tools", exact: true })
      .waitFor({ state: "visible" });
    assert.equal(await page.locator(".wl-studio").count(), 0,
      `${tool.name} must not mount its restricted workspace`);

    const dialog = page.getByRole("dialog");
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(viewport);
      const bounds = await dialog.boundingBox();
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 &&
        bounds.x + bounds.width <= viewport.width + 1 &&
        bounds.y + bounds.height <= viewport.height + 1,
      `${tool.name} production notice must fit the ${viewport.width}px viewport`);
      assert.ok(documentWidth <= viewport.width + 3,
        `${tool.name} production notice must not cause horizontal overflow`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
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

  await page.goto(origin + "/tools", {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.getByRole("heading", { name: "All tools", exact: true })
    .waitFor({ state: "visible", timeout: 30000 });
  const search = page.getByRole("combobox", { name: "Search tools" });

  for (const [term, hiddenName] of [
    ["smartphone", "Smartphone Prototype Lab"],
    ["world lab", "The World Lab"],
  ]) {
    await search.fill(term);
    await page.waitForFunction(() => {
      const list = document.querySelector('[role="listbox"]');
      return Boolean(list) && !list.textContent?.includes("Preparing quick suggestions…");
    }, undefined, { timeout: 30000 });
    assert.equal(await page.getByRole("option").filter({ hasText: hiddenName }).count(), 0,
      `${hiddenName} must be absent from All Tools autocomplete`);
    await search.fill("");

    await page.goto(origin + "/tools?q=" + encodeURIComponent(term), {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await page.getByRole("heading", { name: "All tools", exact: true })
      .waitFor({ state: "visible", timeout: 30000 });
    assert.equal(await page.getByText("Smartphone Prototype Lab", { exact: true }).count(), 0,
      "Smartphone Prototype Lab must be absent from All Tools search results");
    assert.equal(await page.getByText("The World Lab", { exact: true }).count(), 0,
      "The World Lab must be absent from All Tools search results");
    await page.goto(origin + "/tools", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByRole("heading", { name: "All tools", exact: true })
      .waitFor({ state: "visible", timeout: 30000 });
  }

  assert.deepEqual(pageErrors, [], "No unhandled browser page errors");
  console.log("WORLD_LAB_PRODUCTION_GATE_PASS: direct routes blocked; All Tools filter card removed; unreleased workspaces hidden from All Tools results and autocomplete.");
} finally {
  await context.close();
  await browser.close();
}
