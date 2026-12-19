#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { parseGeneratedCatalog } from "./catalog-reader.mjs";
import { REQUIRED_CALCULATOR_BROWSER_TOOL_IDS, selectCalculatorBrowserAuditToolIds } from "./calculator-browser-audit-scope.mjs";
import { writeToolAuditReport } from "./write-tool-audit-report.mjs";

function option(name) {
  const prefix = `--${name}=`;
  return process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

const category = option("category") ?? "calculators";
const baseUrl = option("base-url") ?? process.env.BROWSER_AUDIT_BASE_URL ?? "http://127.0.0.1:8080";
const reportPath = option("report");
const onlyIds = option("only")?.split(",").map((id) => id.trim()).filter(Boolean);
const limit = Number(option("limit") ?? Infinity);
const sampleOption = option("sample") ?? process.env.BROWSER_AUDIT_SAMPLE;
const sampleSize = sampleOption === undefined ? Infinity : Number(sampleOption);
const viewportWidth = Number(option("width") ?? 390);
const concurrency = Number(option("concurrency") ?? process.env.BROWSER_AUDIT_CONCURRENCY ?? 8);
const base = new URL(baseUrl);
if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
  throw new Error("--base-url must be a plain http(s) URL without credentials.");
}
if (!Number.isInteger(viewportWidth) || viewportWidth < 320) throw new Error("--width must be an integer of at least 320px.");
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) throw new Error("--concurrency must be an integer from 1 to 16.");
if (sampleSize !== Infinity && (!Number.isInteger(sampleSize) || sampleSize < 1)) throw new Error("--sample must be a positive integer.");

const sampleOverrides = {
  percentage: { amount: "200", percent: "15" },
  "percentage-change": { from: "100", to: "120" },
  "percentage-of": { part: "25", whole: "100" },
  fraction: { a: "1", b: "2", c: "1", d: "3", op: "add" },
  ratio: { a: "6", b: "9" },
  proportion: { a: "2", b: "4", c: "6", d: "" },
  average: { numbers: "1, 2, 3", weights: "" },
  mean: { numbers: "1, 2, 3" },
  median: { numbers: "1, 2, 3" },
  mode: { numbers: "1, 2, 2, 3" },
  stddev: { numbers: "1, 2, 3" },
  "basic-calculator": { expression: "2 + 3 * 4" },
  quadratic: { a: "1", b: "-3", c: "2" },
  mortgage: { price: "200000", downPayment: "20000", annualRate: "5", years: "30" },
  "break-even": { fixed: "1000", variablePerUnit: "2", pricePerUnit: "10" },
  profit: { cost: "80", price: "100", qty: "2" },
  margin: { cost: "80", price: "100" },
  markup: { cost: "80", markupPercent: "20" },
  roi: { gain: "120", cost: "100" },
  cagr: { start: "100", end: "120", years: "2" },
  discount: { price: "100", percent: "10" },
  tax: { amount: "100", rate: "10" },
  vat: { amount: "100", rate: "20" },
  "ohms-law": { volts: "12", amps: "2", ohms: "", watts: "" },
  circle: { radius: "5", diameter: "", circumference: "", area: "" },
  "math-slope-calculator": { x1: "1", y1: "2", x2: "3", y2: "6" },
  "slope-calculator": { x1: "1", y1: "2", x2: "3", y2: "6" },
  "math-coordinate-geometry-calculator": { x1: "1", y1: "2", x2: "4", y2: "6" },
  "math-matrix-2x2-inverse": { a: "1", b: "2", c: "3", d: "4" },
  "calculus-mean-value-slope": { fA: "1", fB: "3", a: "0", b: "2" },
  "automotive-wheel-torque-from-engine": { engineTorque: "100", gearRatio: "3", finalDrive: "4", efficiency: "0.9" },
  "exercise-average-value-function-avg": { I: "10", a: "0", b: "2" },
  "battery-runtime-calculator": { capacityWh: "500", loadWatts: "100", efficiency: "90" },
  "exercise-break-even-units": { fixed: "100", price: "10", variable: "4" },
  "calculus-logistic-growth": { K: "100", P0: "10", r: "0.1", t: "5" },
  "calorie-deficit-calculator": { maintenance: "2000", deficit: "500" },
  "exercise-compound-growth-n": { A: "1100", P: "1000", r: "0.05", t: "2" },
  "exercise-electric-resistance-parallel-R1": { R: "4", R2: "10" },
  "exercise-electric-resistance-parallel-R2": { R: "4", R1: "10" },
  "engineering-bulk-modulus-from-youngs": { E: "200", nu: "0.3" },
  "engineering-hollow-circle-section-modulus": { D: "10", d: "4" },
  "engineering-shear-modulus-from-youngs": { E: "200", nu: "0.3" },
  "engineering-hollow-circle-inertia": { D: "10", d: "4" },
  "exercise-kinematic-final-velocity-u": { v: "10", a: "2", s: "10" },
  "led-resistor-calculator": { supply: "5", ledVoltage: "2", currentMa: "20" },
  "exercise-lens-u": { f: "10", v: "20" },
  "exercise-lens-v": { f: "10", u: "20" },
  "electrical-ohms-law": { V: "12", I: "2", R: "" },
  "overtime-hours-calculator": { totalPay: "200", regularRate: "20", regularHours: "4", multiplier: "1.5" },
  "electrical-ac-power-factor-correction-capacitor": { P: "1000", V: "240", f: "60", pf1: "0.7", pf2: "0.95" },
  "exercise-pythagorean-a": { c: "5", b: "3" },
  "exercise-pythagorean-b": { c: "5", a: "3" },
  "exercise-slope-m": { x1: "1", y1: "2", x2: "3", y2: "6" },
  "statistics-binomial-probability": { n: "10", k: "2", p: "0.3" },
  "thermal-carnot-efficiency": { Th: "400", Tc: "300" },
  "thermal-radiation-power": { emissivity: "0.8", area: "10", T: "300" },
  "weighted-average-calculator": { values: "1, 2, 3", weights: "2, 3, 4" },
  "science-ohms-law-calculator": { voltage: "12", current: "2", resistance: "" },
  "science-gas-law-calculator": { p1: "2", v1: "3", t1: "300", p2: "4", v2: "5", t2: "" },
  "science-molar-mass-calculator": { masses: "12.01, 2*1.008, 16.00" },
  "finance-gross-profit-calculator": { revenue: "100", cogs: "60" },
  "finance-contribution-margin-calculator": { sales: "100", variableCosts: "60" },
  "finance-irr-calculator": { cashflows: "-1000, 300, 400, 500" },
};

function sampleForField(field, formula) {
  const override = sampleOverrides[formula];
  if (override && Object.hasOwn(override, field.name)) return String(override[field.name]);
  if (field.type === "select") return String(field.defaultValue ?? field.options?.[0]?.value ?? "");
  if (/optional/i.test(field.label ?? "") || /leave\s+(?:blank|empty)/i.test(field.hint ?? "")) return "";
  if (field.defaultValue !== undefined) return String(field.defaultValue);
  if (field.type === "textarea") {
    if (/probabilit/i.test(field.name + field.label)) return "0.2, 0.3, 0.5";
    if (/weight/i.test(field.name + field.label)) return "";
    return "1, 2, 3";
  }
  if (field.name === "expression") return "2 + 3 * 4";
  if (field.type === "text") return field.name === "base" ? "10" : "2";
  return "2";
}

function alternateSampleForField(field, currentValue, formula) {
  if (field.type === "select" || !String(currentValue).trim()) return String(currentValue);
  if (formula === "percentage-calorie-macro-calculator") {
    const values = { proteinPercent: "25", carbPercent: "50", fatPercent: "25" };
    if (Object.hasOwn(values, field.name)) return values[field.name];
  }
  if (formula === "electrical-ac-power-factor-correction-capacitor" && (field.name === "pf1" || field.name === "pf2")) {
    return field.name === "pf1" ? "0.65" : "0.9";
  }
  if (formula === "statistics-binomial-probability" && field.name === "p") return "0.4";
  if (formula === "weighted-average-calculator" && field.name === "weights") return "1, 3, 5";
  if (formula === "tip-split-calculator" && field.name === "people") return String(Math.max(1, Math.round(Number(currentValue) + 1)));
  if (formula === "sleep-duration-calculator" && /Hour$/.test(field.name)) return String((Number(currentValue) + 3) % 24);
  if (formula === "work-hours-calculator" && /Hour$/.test(field.name)) return field.name === "startHour" ? "9" : "18";
  if (/poisson ratio|\bnu\b/i.test(`${field.name} ${field.label}`)) return "0.25";
  if (/emissivity/i.test(`${field.name} ${field.label}`)) return "0.75";
  if (/power factor|\bpf\b/i.test(`${field.name} ${field.label}`)) return "0.8";
  if (/efficiency/i.test(`${field.name} ${field.label}`)) return Number(currentValue) <= 1 ? "0.75" : "80";
  if (formula === "finance-irr-calculator" && field.name === "cashflows") return "-1200, 400, 500, 600";
  if (field.type === "textarea") {
    if (/probabilit/i.test(field.name + field.label)) return "0.1, 0.3, 0.6";
    if (/weight/i.test(field.name + field.label)) return "";
    if (field.name === "masses") return "24.02, 2*1.008";
    return "2, 4, 8";
  }
  if (field.name === "expression") return "18 / 3 + 4";
  const numericValue = Number(String(currentValue).replace(/,/g, ""));
  const precisionField = /significant figures/i.test(`${field.name} ${field.label}`);
  const decimalPlacesField = /decimal places/i.test(`${field.name} ${field.label}`);
  if ((precisionField || decimalPlacesField) && Number.isFinite(numericValue)) {
    const nextInteger = Math.round(numericValue * 1.5 + 1);
    return String(precisionField ? Math.min(15, Math.max(1, nextInteger)) : Math.min(20, Math.max(0, nextInteger)));
  }
  if (Number.isFinite(numericValue)) return String(numericValue < 0 ? numericValue * 1.5 : numericValue * 1.5 + 1);
  return String(currentValue);
}

function visibleRows(form) {
  return form.locator("dl > div").evaluateAll((rows) =>
    rows.map((row) => ({
      label: row.querySelector("dt")?.textContent?.trim() ?? "",
      value: row.querySelector("dd > span")?.textContent?.trim() ?? "",
    })),
  );
}

function isExpectedBillingConsoleError(message, url) {
  return url?.endsWith("/api/billing/tool-access") &&
    /Failed to load resource: the server responded with a status of (401|404|503)/i.test(message);
}

const allTools = parseGeneratedCatalog(readFileSync(new URL("../src/data/catalog.ts", import.meta.url), "utf8"));
const activeCategoryTools = allTools.filter((tool) => tool.category === category && tool.status === "active");
const activeTools = activeCategoryTools.filter((tool) => tool.engine?.type === "calculator");
const nonCalculatorTools = activeCategoryTools.filter((tool) => tool.engine?.type !== "calculator");
const isAllowedBusinessRoute = (tool) => tool.id === "break-even-calculator" && tool.engine?.type === "business" && tool.engine?.op === "break-even";
const unexpectedNonCalculatorTools = nonCalculatorTools.filter((tool) => !isAllowedBusinessRoute(tool));
if (category === "calculators" && unexpectedNonCalculatorTools.length) {
  throw new Error(`Unexpected non-calculator engines in the calculator category: ${unexpectedNonCalculatorTools.map((tool) => tool.id).join(", ")}`);
}
if (onlyIds) {
  const crossEngineIds = onlyIds.filter((id) => activeCategoryTools.some((tool) => tool.id === id && tool.engine?.type !== "calculator"));
  if (crossEngineIds.length) throw new Error(`These active routes use a non-calculator engine and are not part of this audit: ${crossEngineIds.join(", ")}`);
}
const selectedToolIds = selectCalculatorBrowserAuditToolIds(activeTools.map((tool) => tool.id), {
  sampleSize,
  limit,
  onlyIds,
  mandatoryToolIds: category === "calculators" ? REQUIRED_CALCULATOR_BROWSER_TOOL_IDS : [],
});
const activeToolById = new Map(activeTools.map((tool) => [tool.id, tool]));
const tools = selectedToolIds.map((id) => activeToolById.get(id));
if (!tools.length) throw new Error(`No active tools found for category "${category}".`);

const vite = await createServer({
  configFile: "vite.config.ts",
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
  logLevel: "error",
});
let browser;
try {
  const { calculators } = await vite.ssrLoadModule("/src/lib/engines/formulas.ts");
  const formulaFailures = [];
  let formulaCases = 0;
  for (const tool of activeTools) {
    const formula = tool.engine?.formula;
    const definition = tool.engine?.type === "calculator" ? calculators[formula] : null;
    if (!definition) {
      formulaFailures.push({ id: tool.id, formula, phase: "definition", error: "No calculator definition." });
      continue;
    }
    for (const phase of ["sample", "alternate"]) {
      const values = Object.fromEntries(definition.fields.map((field) => {
        const sample = sampleForField(field, formula);
        return [field.name, phase === "sample" ? sample : alternateSampleForField(field, sample, formula)];
      }));
      formulaCases++;
      try {
        const outputs = definition.compute(values);
        if (!Array.isArray(outputs) || !outputs.length) throw new Error("Formula returned no outputs.");
        if (outputs.some(({ value }) => !String(value ?? "").trim() || /NaN|Infinity|undefined/i.test(String(value)))) {
          throw new Error("Formula returned an empty or non-finite output.");
        }
      } catch (error) {
        formulaFailures.push({ id: tool.id, formula, phase, error: String(error?.message ?? error) });
        console.error(`FORMULA FAIL ${tool.id} (${phase}): ${String(error?.message ?? error)}`);
      }
    }
  }
  console.log(`Formula preflight: ${formulaCases} sample cases across ${activeTools.length} calculator-engine routes; excluded ${nonCalculatorTools.length} non-calculator category routes; failures ${formulaFailures.length}.`);
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage({ viewport: { width: viewportWidth, height: 844 } });
  const browserErrors = [];
  page.on("pageerror", (error) => browserErrors.push({ tool: "category index", type: "pageerror", message: error.message }));
  page.on("console", (message) => {
    const url = message.location().url || null;
    if (message.type() === "error" && !isExpectedBillingConsoleError(message.text(), url)) {
      browserErrors.push({ tool: "category index", type: "console", message: message.text(), url });
    }
  });
  page.on("response", (response) => {
    if (response.status() === 406) browserErrors.push({ tool: "category index", type: "http-response", status: 406, url: response.url(), resourceType: response.request().resourceType() });
  });

  const failures = [];
  const toolResults = [];
  let tested = 0;
  const categoryPath = `/tools/${encodeURIComponent(category)}`;
  try {
    const categoryResponse = await page.goto(new URL(categoryPath, base).href, { waitUntil: "networkidle", timeout: 30000 });
    await page.locator("h1").first().waitFor({ state: "visible", timeout: 10000 });
    const categoryHeading = await page.locator("h1").first().textContent();
    if (!categoryResponse?.ok() || !categoryHeading?.trim()) {
      failures.push({ type: "category-index", status: categoryResponse?.status() ?? 0, heading: categoryHeading?.trim() ?? "" });
    }
  } catch (error) {
    failures.push({ type: "category-index", error: String(error?.message ?? error) });
  }

  let nextIndex = 0;
  let completed = 0;
  async function runWorker(page) {
    let currentTool = "unknown calculator";
    let currentToolRuntimeErrors = [];
    page.on("pageerror", (error) => {
      browserErrors.push({ tool: currentTool, type: "pageerror", message: error.message });
      currentToolRuntimeErrors.push(error.message);
    });
    page.on("console", (message) => {
      if (message.type() === "error") {
        const detail = message.text();
        const url = message.location().url || null;
        if (!isExpectedBillingConsoleError(detail, url)) {
          browserErrors.push({ tool: currentTool, type: "console", message: detail, url });
          currentToolRuntimeErrors.push(detail);
        }
      }
    });
    page.on("response", (response) => {
      if (response.status() === 406) {
        const detail = `HTTP 406 from ${response.url()} (${response.request().resourceType()})`;
        browserErrors.push({ tool: currentTool, type: "http-response", status: 406, url: response.url(), resourceType: response.request().resourceType() });
        currentToolRuntimeErrors.push(detail);
      }
    });
    while (true) {
    const i = nextIndex++;
    if (i >= tools.length) break;
    const tool = tools[i];
    currentTool = tool.id;
    currentToolRuntimeErrors = [];
    const formula = tool.engine?.formula;
    const definition = tool.engine?.type === "calculator" ? calculators[formula] : null;
    const url = new URL(`/tools/${encodeURIComponent(category)}/${encodeURIComponent(tool.slug)}`, base).href;
    const result = { id: tool.id, name: tool.name, formula, url, ok: false };
    try {
      if (!definition) throw new Error(`No calculator definition for ${String(formula)}.`);
      const response = await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
      if (!response?.ok()) throw new Error(`Detail route returned HTTP ${response?.status() ?? 0}.`);
      const heading = (await page.locator("h1").first().textContent())?.trim() ?? "";
      if (!heading) throw new Error(`Detail route did not render a visible non-empty heading for "${tool.id}".`);
      await page.waitForFunction(
        (toolId) => document.documentElement.dataset.envToolHydrated === toolId ||
          document.querySelector('[aria-label="Access checklist"]') !== null,
        tool.id,
        { timeout: 20000 },
      );
      result.heading = heading;
      const accessChecklist = page.locator('[aria-label="Access checklist"]');
      const accessState = await accessChecklist.getAttribute("data-env-access-state");
      if (accessState && accessState !== "ready") {
        if (currentToolRuntimeErrors.length) {
          throw new Error(`Browser runtime errors: ${currentToolRuntimeErrors.join(" | ")}`);
        }
        result.ok = true;
        result.accessGated = true;
        result.accessGateHeading = "Access checklist: " + accessState;
        toolResults.push({
          toolId: tool.id,
          status: "passed",
          checks: ["routeRendering", "inlineAccessChecklist", "runtimeErrorCheck"],
          notes: `The calculator route and tool UI remained mounted without browser runtime errors; execution interaction checks were correctly held while access state was ${accessState}.`,
        });
        tested++;
        completed++;
        continue;
      }
      const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Calculate", exact: true }) }).first();
      await form.waitFor({ state: "visible", timeout: 10000 });

      // First submit an entirely blank form. No failed submission should be recorded as valid history.
      for (const field of definition.fields) {
        if (field.type === "select") continue;
        await form.locator(`[id="${field.name}"]`).fill("");
      }
      await form.getByRole("button", { name: "Calculate", exact: true }).click();
      let blankErrorVisible = false;
      try {
        await form.locator('[role="alert"]').first().waitFor({ state: "visible", timeout: 5000 });
        blankErrorVisible = true;
      } catch {}
      const blankResultCount = await form.locator("dl").count();
      const blankHistoryCount = await form.locator('section[aria-label="Recent calculations"]').count();
      if (!blankErrorVisible) throw new Error(`Blank submission did not show an accessible validation error (results=${blankResultCount}, history=${blankHistoryCount}).`);
      if (blankResultCount || blankHistoryCount) {
        throw new Error(`Blank submission produced visible results/history (results=${blankResultCount}, history=${blankHistoryCount}).`);
      }

      const values = {};
      for (const field of definition.fields) {
        const value = sampleForField(field, formula);
        values[field.name] = value;
        const control = form.locator(`[id="${field.name}"]`);
        if (field.type === "select") await control.selectOption(value);
        else await control.fill(value);
      }
      const expected = definition.compute(values);
      if (!Array.isArray(expected) || !expected.length) throw new Error("Formula did not return any outputs for its valid test input.");
      const knownAnswers = {
        "science-gas-law-calculator": [{ label: "T₂", value: "1,000" }],
        "science-molar-mass-calculator": [{ label: "Total molar mass", value: "30.026" }],
        "finance-irr-calculator": [{ label: "IRR", value: "8.89633947" }],
      }[tool.id];
      if (knownAnswers && JSON.stringify(expected.map(({ label, value }) => ({ label: String(label), value: String(value) }))) !== JSON.stringify(knownAnswers)) {
        throw new Error(`Known-answer check failed. Expected ${JSON.stringify(knownAnswers)}; formula returned ${JSON.stringify(expected)}.`);
      }
      await form.getByRole("button", { name: "Calculate", exact: true }).click();
      const resultList = form.locator("dl");
      await resultList.waitFor({ state: "visible", timeout: 5000 });
      const actual = await visibleRows(form);
      const expectedPairs = expected.map(({ label, value }) => ({ label: String(label), value: String(value) }));
      if (JSON.stringify(actual) !== JSON.stringify(expectedPairs)) {
        throw new Error(`Rendered result differs from calculator definition. Expected ${JSON.stringify(expectedPairs)}; received ${JSON.stringify(actual)}.`);
      }
      if (actual.some((row) => !row.value || /NaN|Infinity|undefined/i.test(row.value))) {
        throw new Error(`Output includes an empty or non-finite result: ${JSON.stringify(actual)}.`);
      }
      const alternateValues = {};
      for (const field of definition.fields) {
        const value = alternateSampleForField(field, values[field.name], formula);
        alternateValues[field.name] = value;
        const control = form.locator(`[id="${field.name}"]`);
        if (field.type === "select") await control.selectOption(value);
        else await control.fill(value);
      }
      const alternateExpected = definition.compute(alternateValues);
      if (!Array.isArray(alternateExpected) || !alternateExpected.length) throw new Error("Formula did not return outputs for its second valid input.");
      const knownAlternateAnswers = {
        "finance-irr-calculator": [{ label: "IRR", value: "11.21871874" }],
      }[tool.id];
      if (knownAlternateAnswers && JSON.stringify(alternateExpected.map(({ label, value }) => ({ label: String(label), value: String(value) }))) !== JSON.stringify(knownAlternateAnswers)) {
        throw new Error(`Second known-answer check failed. Expected ${JSON.stringify(knownAlternateAnswers)}; formula returned ${JSON.stringify(alternateExpected)}.`);
      }
      await form.getByRole("button", { name: "Calculate", exact: true }).click();
      await resultList.waitFor({ state: "visible", timeout: 5000 });
      const alternateActual = await visibleRows(form);
      const alternateExpectedPairs = alternateExpected.map(({ label, value }) => ({ label: String(label), value: String(value) }));
      if (JSON.stringify(alternateActual) !== JSON.stringify(alternateExpectedPairs)) {
        throw new Error(`Second valid result differs from calculator definition. Expected ${JSON.stringify(alternateExpectedPairs)}; received ${JSON.stringify(alternateActual)}.`);
      }
      if (alternateActual.some((row) => !row.value || /NaN|Infinity|undefined/i.test(row.value))) {
        throw new Error(`Second input produced an empty or non-finite result: ${JSON.stringify(alternateActual)}.`);
      }
      if (tool.id === "finance-irr-calculator") {
        await form.locator('[id="cashflows"]').fill("1, 2, 3");
        await form.getByRole("button", { name: "Calculate", exact: true }).click();
        const error = await form.locator('[role="alert"]').textContent();
        if (!/at least one negative and one positive/i.test(error ?? "")) {
          throw new Error("IRR accepted cash flows without both negative and positive values.");
        }
        await form.locator('[id="cashflows"]').fill("-100, 200, -100");
        await form.getByRole("button", { name: "Calculate", exact: true }).click();
        const multipleSignError = await form.locator('[role="alert"]').textContent();
        if (!/multiple sign changes/i.test(multipleSignError ?? "")) {
          throw new Error("IRR accepted cash flows with multiple sign changes and potentially ambiguous roots.");
        }
        result.irrInvalidCasesPassed = 2;
      }
      if (tool.id === "science-gas-law-calculator") {
        const gasIds = ["p1", "v1", "t1", "p2", "v2", "t2"];
        const submitGasValues = async (values) => {
          for (let index = 0; index < gasIds.length; index++) {
            await form.locator(`[id="${gasIds[index]}"]`).fill(values[index] ?? "");
          }
          await form.getByRole("button", { name: "Calculate", exact: true }).click();
          return (await form.locator('[role="alert"]').textContent()) ?? "";
        };
        const rejectsFour = /exactly five/i.test(await submitGasValues(["2", "3", "300", "4", "", ""]));
        const rejectsSix = /exactly five/i.test(await submitGasValues(["2", "3", "300", "4", "5", "350"]));
        const rejectsZero = /greater than 0/i.test(await submitGasValues(["0", "3", "300", "4", "5", ""]));
        if (!rejectsFour || !rejectsSix || !rejectsZero) {
          throw new Error(`Gas Law invalid-input checks failed (four=${rejectsFour}, six=${rejectsSix}, zero=${rejectsZero}).`);
        }
        result.invalidInputCasesPassed = 3;
      }
      if (currentToolRuntimeErrors.length) {
        throw new Error(`Browser runtime errors: ${currentToolRuntimeErrors.join(" | ")}`);
      }
      result.ok = true;
      result.outputCount = alternateActual.length;
      result.validInputCases = 2;
      result.emptySubmissionRejected = true;
      toolResults.push({
        toolId: tool.id,
        status: "passed",
        checks: ["routeRendering", "interactionExecution", "outputValidation", "runtimeErrorCheck"],
        notes: `The exact calculator route rendered and hydrated with heading "${result.heading}", rejected a blank submission, returned two validated results matching the engine definition, and produced no browser runtime errors.`,
      });
      tested++;
    } catch (error) {
      result.error = String(error?.message ?? error);
      failures.push(result);
      toolResults.push({
        toolId: tool.id,
        status: "blocked",
        blockedChecks: ["routeRendering", "interactionExecution", "outputValidation", "runtimeErrorCheck"],
        notes: [result.error, ...currentToolRuntimeErrors].join(" "),
      });
      console.error(`FAIL ${tool.id}: ${result.error}`);
    }
    completed++;
    if (completed % 25 === 0 || completed === tools.length) {
      console.log(`Progress: ${completed}/${tools.length} calculator routes; passed ${tested}; failures ${failures.length}.`);
    }
  }
  }

  const workerPages = await Promise.all(
    Array.from({ length: Math.min(concurrency, tools.length) }, () => browser.newPage({ viewport: { width: viewportWidth, height: 844 } })),
  );
  await Promise.all(workerPages.map(runWorker));

  const report = {
    baseUrl: base.origin,
    category,
    viewport: { width: viewportWidth, height: 844 },
    totalActive: activeCategoryTools.length,
    calculatorEngineTools: activeTools.length,
    nonCalculatorRoutesExcluded: nonCalculatorTools.map((tool) => tool.id),
    browserRoutesSelected: tools.length,
    selectedToolIds,
    formulaCases,
    formulaFailures,
    tested,
    passed: tested,
    failures,
    toolResults: tools.map((tool) => toolResults.find((result) => result.toolId === tool.id)).filter(Boolean),
    browserErrors,
    ok: failures.length === 0 && formulaFailures.length === 0 && browserErrors.length === 0,
  };
  if (reportPath) {
    const destination = resolve(reportPath);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, `${JSON.stringify(report, null, 2)}\n`);
    report.reportPath = destination;
  }
  const orderedToolResults = tools.map((tool) => toolResults.find((result) => result.toolId === tool.id)).filter(Boolean);
  writeToolAuditReport({
    auditId: "calculators-browser",
    reportPath: process.env.TOOL_AUDIT_REPORT_PATH ?? "",
    toolResults: orderedToolResults,
  });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  await browser?.close();
  await vite.close();
}
