import assert from "node:assert/strict";
import test from "node:test";
import { ADSTERRA_PLACEMENT_FAILED_EVENT, ADSTERRA_PLACEMENT_LOADED_EVENT, hasVisibleAdsterraPlacement, waitForAdsterraPlacement } from "./placement-access.ts";

test("Adsterra access opens only after a placement load event confirms a visible frame", async () => {
  const target = new EventTarget();
  const pending = waitForAdsterraPlacement(target, 100, () => true);
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_LOADED_EVENT));
  assert.equal(await pending, true);
});

test("Adsterra access remains locked when no placement loads", async () => {
  const target = new EventTarget();
  assert.equal(await waitForAdsterraPlacement(target, 5), false);
});

test("a timed-out placement listener is cleaned up", async () => {
  const target = new EventTarget();
  assert.equal(await waitForAdsterraPlacement(target, 1), false);
  // Dispatching after timeout must not change the already-resolved result.
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_LOADED_EVENT));
});

test("a cached placement that loaded before subscription is replayed", async () => {
  const target = new EventTarget();
  assert.equal(await waitForAdsterraPlacement(target, 100, () => true), true);
});

test("a provider script failure keeps ad-supported access locked", async () => {
  const target = new EventTarget();
  const pending = waitForAdsterraPlacement(target, 100);
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_FAILED_EVENT));
  assert.equal(await pending, false);
});
test("one failed placement does not block a later visible placement from unlocking access", async () => {
  const target = new EventTarget();
  let visible = false;
  const pending = waitForAdsterraPlacement(target, 100, () => visible);
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_FAILED_EVENT));
  visible = true;
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_LOADED_EVENT));
  assert.equal(await pending, true);
});

test("a provider load event alone cannot unlock access without a visible placement", async () => {
  const target = new EventTarget();
  let visible = false;
  const pending = waitForAdsterraPlacement(target, 10, () => visible);
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_LOADED_EVENT));
  assert.equal(await pending, false);
});

test("a load event racing the frame render still unlocks once the frame appears", async () => {
  const target = new EventTarget();
  let visible = false;
  const pending = waitForAdsterraPlacement(target, 2_000, () => visible);
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_LOADED_EVENT));
  // Frame appears shortly after the event (React commit / provider swap).
  setTimeout(() => { visible = true; }, 250);
  assert.equal(await pending, true);
});

function fakeVisiblePlacement(options: { src?: string; width?: number; height?: number; display?: string; visibility?: string; opacity?: string }) {
  const placement = {
    parentElement: null,
    contains: () => true,
    querySelectorAll: () => [frame],
  } as unknown as HTMLElement;
  const frame = {
    isConnected: true,
    parentElement: placement,
    getAttribute: (name: string) => name === "src" ? (options.src ?? "https://ads.example/ad") : null,
    getBoundingClientRect: () => ({ width: options.width ?? 300, height: options.height ?? 250 }),
  } as unknown as HTMLIFrameElement;
  const documentRef = {
    location: { origin: "https://envtools.store" },
    baseURI: "https://envtools.store/tools/example",
    defaultView: {
      location: { origin: "https://envtools.store", href: "https://envtools.store/tools/example" },
      getComputedStyle: () => ({
        display: options.display ?? "block",
        visibility: options.visibility ?? "visible",
        opacity: options.opacity ?? "1",
      }),
    },
    querySelectorAll: () => [placement],
  } as unknown as Document;
  return documentRef;
}

test("only a visible third-party HTTP placement frame can satisfy the ad access check", () => {
  assert.equal(hasVisibleAdsterraPlacement(fakeVisiblePlacement({})), true);
  assert.equal(hasVisibleAdsterraPlacement(fakeVisiblePlacement({ src: "about:blank" })), false);
  assert.equal(hasVisibleAdsterraPlacement(fakeVisiblePlacement({ src: "/local-frame" })), false);
  assert.equal(hasVisibleAdsterraPlacement(fakeVisiblePlacement({ width: 0 })), false);
  assert.equal(hasVisibleAdsterraPlacement(fakeVisiblePlacement({ display: "none" })), false);
  assert.equal(hasVisibleAdsterraPlacement(fakeVisiblePlacement({ opacity: "0" })), false);
});

