import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createApplicationOnlineSynchronizer, isApplicationOnline } from "./policy.ts";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function installBrowser(
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  options: { immediateTimeout?: boolean; online?: boolean } = {},
) {
  let timeoutCalls = 0;
  const fakeWindow = {
    location: { origin: "https://env.example" },
    fetch: fetchImpl,
    setTimeout: options.immediateTimeout
      ? (callback: TimerHandler) => {
          timeoutCalls += 1;
          if (timeoutCalls === 1 && typeof callback === "function") callback();
          return 1;
        }
      : globalThis.setTimeout.bind(globalThis),
    clearTimeout: options.immediateTimeout
      ? () => undefined
      : globalThis.clearTimeout.bind(globalThis),
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: options.online ?? true },
  });
}

function response(ok: boolean, url: string): Response {
  return { ok, url } as Response;
}

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
  else Reflect.deleteProperty(globalThis, "navigator");
});

test("a reachable enV origin overrides a stale navigator.offline hint", async () => {
  installBrowser(async () => response(true, "https://env.example/"), { online: false });
  assert.equal(await isApplicationOnline(), true);
});

test("a timed-out HEAD request does not abort the fallback request", async () => {
  const signals: AbortSignal[] = [];
  installBrowser(async (_input, init) => {
    const signal = init?.signal as AbortSignal;
    signals.push(signal);
    if (init?.method === "HEAD") {
      assert.equal(signal.aborted, true);
      throw new DOMException("The request timed out.", "AbortError");
    }
    assert.equal(init?.method, "GET");
    assert.equal(signal.aborted, false);
    return response(true, "https://env.example/ads.txt");
  }, { immediateTimeout: true });

  assert.equal(await isApplicationOnline(), true);
  assert.equal(signals.length, 2);
  assert.notEqual(signals[0], signals[1]);
});

test("a failed or cross-origin fallback does not count as application reachability", async () => {
  installBrowser(async (input, init) => {
    if (init?.method === "HEAD") return response(false, String(input));
    return response(true, "https://redirect.example/ads.txt");
  });
  assert.equal(await isApplicationOnline(), false);
});

test("only the latest connectivity probe may update application state", async () => {
  const resolvers: Array<(value: boolean) => void> = [];
  const updates: boolean[] = [];
  const sync = createApplicationOnlineSynchronizer(
    (online) => updates.push(online),
    () => new Promise<boolean>((resolve) => resolvers.push(resolve)),
  );

  const oldProbe = sync.refresh();
  const latestProbe = sync.refresh();
  resolvers[1]!(true);
  assert.equal(await latestProbe, true);
  resolvers[0]!(false);
  assert.equal(await oldProbe, null);
  assert.deepEqual(updates, [true]);
  sync.dispose();
});

test("disposed connectivity probes cannot update state", async () => {
  let resolveProbe!: (value: boolean) => void;
  const updates: boolean[] = [];
  const sync = createApplicationOnlineSynchronizer(
    (online) => updates.push(online),
    () => new Promise<boolean>((resolve) => { resolveProbe = resolve; }),
  );
  const pending = sync.refresh();
  sync.dispose();
  resolveProbe(true);
  assert.equal(await pending, null);
  assert.deepEqual(updates, []);
});
