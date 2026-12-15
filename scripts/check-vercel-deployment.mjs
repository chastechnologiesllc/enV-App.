#!/usr/bin/env node

import {
  DEPLOYMENT_WAIT_TIMEOUT_MS,
  waitForHomepageDeployment,
} from "./live-seo-deployment-wait.mjs";

const ORIGIN = (process.env.VERCEL_DEPLOYMENT_URL || "https://envapp-plum.vercel.app").replace(/\/+$/, "");
const EXPECTED_TITLE = "enV | Professional Workspaces, Tools & Software";
const EXPECTED_SHA = process.env.GITHUB_SHA?.trim() ?? "";

const result = await waitForHomepageDeployment({
  origin: ORIGIN,
  expectedTitle: EXPECTED_TITLE,
  expectedSha: EXPECTED_SHA,
  requestHeaders: { "user-agent": "enV-vercel-git-deployment-smoke/1.0" },
});

if (!result.matched) {
  console.error(
    "Vercel Git deployment did not serve the expected application build within "
    + Math.round(DEPLOYMENT_WAIT_TIMEOUT_MS / 60_000)
    + " minutes. Expected commit: "
    + (EXPECTED_SHA || "latest main")
    + ". Last response: "
    + JSON.stringify(result.last)
    + ". Attempts: "
    + result.attempts
  );
  process.exit(1);
}

console.log(
  "Vercel Git deployment ready: "
  + JSON.stringify({
    origin: ORIGIN,
    status: result.last.status,
    title: result.last.title,
    buildSha: result.last.buildSha,
    expectedSha: EXPECTED_SHA || null,
    attempts: result.attempts,
    elapsedMs: result.elapsedMs,
  })
);
