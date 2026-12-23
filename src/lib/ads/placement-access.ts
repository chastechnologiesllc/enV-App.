export const ADSTERRA_PLACEMENT_LOADED_EVENT = "env:adsterra-placement-loaded";
export const ADSTERRA_PLACEMENT_FAILED_EVENT = "env:adsterra-placement-failed";
export const ADSTERRA_ACCESS_LOAD_TIMEOUT_MS = 20_000;

function isExternalHttpFrame(frame: HTMLIFrameElement, baseUrl: string, ownOrigin: string): boolean {
  const rawSource = frame.getAttribute("src");
  if (!rawSource || rawSource === "about:blank") return false;
  try {
    const source = new URL(rawSource, baseUrl);
    return (source.protocol === "https:" || source.protocol === "http:") &&
      source.origin !== ownOrigin;
  } catch {
    return false;
  }
}

/** Require a real, visible third-party HTTP(S) iframe inside an enV ad placement. */
export function hasVisibleAdsterraPlacement(documentRef: Document = document): boolean {
  const view = documentRef.defaultView;
  if (!view) return false;

  return Array.from(documentRef.querySelectorAll<HTMLElement>("[data-adsterra-placement]")).some((placement) => {
    return Array.from(placement.querySelectorAll<HTMLIFrameElement>("iframe")).some((frame) => {
      if (!frame.isConnected || !isExternalHttpFrame(frame, view.location.href, view.location.origin)) return false;
      let element: HTMLElement | null = frame;
      while (element && placement.contains(element)) {
        const style = view.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
        element = element.parentElement;
      }
      const rect = frame.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1;
    });
  });
}

/** Wait until the provider inserts a visible frame in the actual placement slot. */
export function waitForVisibleAdsterraFrame(
  slot: HTMLElement,
  timeoutMs = 5_000,
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(check);
    const finish = (visible: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      observer?.disconnect();
      resolve(visible);
    };
    function check() {
      const view = slot.ownerDocument.defaultView;
      if (!view) return;
      const frame = slot.querySelector<HTMLIFrameElement>("iframe");
      if (!frame || !frame.isConnected || !isExternalHttpFrame(frame, view.location.href, view.location.origin)) return;
      let element: HTMLElement | null = frame;
      while (element && slot.contains(element)) {
        const style = view.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return;
        element = element.parentElement;
      }
      const rect = frame.getBoundingClientRect();
      if (rect.width > 1 && rect.height > 1) finish(true);
    }
    observer?.observe(slot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "src", "width", "height"],
    });
    timer = setTimeout(() => finish(false), Math.max(0, timeoutMs));
    check();
  });
}

/**
 * Wait for a placement script to load and for enV to observe its visible frame.
 * A blocked script, hidden iframe, missing frame, or timeout fails closed.
 *
 * A provider "loaded" event is dispatched from a component effect, so the
 * frame can lag the event by a few frames while React commits the placement
 * slot. Poll briefly after a loaded event (and at timeout) instead of
 * discarding a real load because the visibility probe raced the render.
 * A load event alone still never unlocks: a visible frame is required.
 */
export function waitForAdsterraPlacement(
  target: EventTarget,
  timeoutMs = ADSTERRA_ACCESS_LOAD_TIMEOUT_MS,
  isAlreadyLoaded: () => boolean = () => false,
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let loadSignalledAt = 0;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      if (timeout !== null) clearTimeout(timeout);
      if (poll !== null) clearInterval(poll);
      target.removeEventListener(ADSTERRA_PLACEMENT_LOADED_EVENT, onLoaded);
      target.removeEventListener(ADSTERRA_PLACEMENT_FAILED_EVENT, onFailed);
      resolve(loaded);
    };
    const probe = () => {
      if (isAlreadyLoaded()) { finish(true); return true; }
      return false;
    };
    const onLoaded = () => {
      if (probe()) return;
      loadSignalledAt = Date.now();
      if (poll === null) {
        poll = setInterval(() => {
          if (probe()) return;
          // Give the provider frame a bounded grace window after the load
          // event, then fail closed if nothing visible ever appeared.
          if (Date.now() - loadSignalledAt >= 3_000) finish(false);
        }, 100);
      }
    };
    // A single placement can be blocked while another placement on the page still loads.
    const onFailed = () => { probe(); };
    target.addEventListener(ADSTERRA_PLACEMENT_LOADED_EVENT, onLoaded, { once: true });
    target.addEventListener(ADSTERRA_PLACEMENT_FAILED_EVENT, onFailed, { once: true });
    if (probe()) return;
    timeout = setTimeout(() => finish(probe() ? true : false), Math.max(0, timeoutMs));
  });
}
