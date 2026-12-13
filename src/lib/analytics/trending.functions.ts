import { createServerFn } from "@tanstack/react-start";
import { getPublicTrendingTools } from "./analytics.server";

/**
 * Home Trending ranks exact 30-day shared page views plus consented tool
 * starts. Completions break ties; snapshots/raw rows are de-duplicated, and
 * no synthetic or weighted activity is used.
 */
export const loadHomeTrendingTools = createServerFn({ method: "GET" }).handler(async () => {
  return getPublicTrendingTools();
});
