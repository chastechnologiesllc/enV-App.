// Things the build waits on (a download, a device check, a sound decode) must never wait for ever:
// each gets a time limit, and the person's Cancel must be able to end the wait.

/** Thrown when a wait runs out of time. `name` is "TimeoutError", the same name the browser uses. */
export class WaitTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

export function abortError(message = "The build was cancelled."): Error {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

/** Resolve with `promise`, or reject with a TimeoutError after `ms`. The promise itself is not stopped; its late result is ignored. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new WaitTimeoutError(message)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** Like `withTimeout` but gives `fallback` instead of rejecting (for checks where "no answer" simply means "unknown"). */
export function withTimeoutOr<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return new Promise<T | F>((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

/**
 * Resolve with `promise`, or reject with an AbortError as soon as `signal` aborts, even if the work behind `promise`
 * cannot be interrupted. `onLate` receives a value that arrives after the abort, so it can be cleaned up.
 */
export function abortable<T>(promise: Promise<T>, signal: AbortSignal | undefined, onLate?: (value: T) => void): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(abortError());
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        if (settled) { onLate?.(value); return; }
        settled = true;
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        reject(error);
      },
    );
  });
}

export interface FetchLimits {
  /** Longest wait for the server to start answering. */
  connectMs: number;
  /** Longest stretch in which no more data arrives once it has started. */
  stallMs: number;
  /** Longest for the whole download, however well it is going. */
  totalMs: number;
  /** Refuse a body larger than this. */
  maxBytes: number;
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const seconds = (ms: number): string => {
  const n = Math.max(1, Math.round(ms / 1000));
  return n + (n === 1 ? " second" : " seconds");
};

/**
 * Download a file with a time limit on every stage: waiting for the answer, gaps while the data comes, and the total.
 * `check` sees the response before its body is read and may throw (a bad status, a file that is too big).
 */
export async function fetchBytesBounded(
  url: string,
  init: RequestInit,
  limits: FetchLimits,
  check?: (response: Response) => void,
  fetchFn: FetchFn = (input, options) => fetch(input, options),
  onProgress?: (received: number) => void,
): Promise<Uint8Array> {
  const callerSignal = init.signal;
  const controller = new AbortController();
  let cancelledByCaller = false;
  // fetch and its body reader normally reject when aborted; racing them against this makes sure the wait ends even where they do not
  const aborted = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener("abort", () => reject(cancelledByCaller ? abortError() : new Error("The download was stopped.")), { once: true });
  });
  aborted.catch(() => undefined);
  const cancelFromCaller = () => {
    cancelledByCaller = true;
    controller.abort();
  };
  if (callerSignal?.aborted) cancelFromCaller();
  else callerSignal?.addEventListener("abort", cancelFromCaller, { once: true });
  let timeoutMessage: string | null = null;
  const fail = (message: string) => {
    if (timeoutMessage === null) timeoutMessage = message;
    controller.abort();
  };
  const connectTimer = setTimeout(() => fail("the model server did not answer within " + seconds(limits.connectMs)), limits.connectMs);
  const totalTimer = setTimeout(() => fail("the download took longer than " + seconds(limits.totalMs)), limits.totalMs);
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  const armStall = () => {
    if (stallTimer !== undefined) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => fail("the download stopped for " + seconds(limits.stallMs)), limits.stallMs);
  };
  try {
    let response: Response;
    try {
      response = await Promise.race([fetchFn(url, { ...init, signal: controller.signal }), aborted]);
    } finally {
      clearTimeout(connectTimer);
    }
    check?.(response);
    armStall();
    const chunks: Uint8Array[] = [];
    let length = 0;
    const tooBig = () => new Error("This file is larger than the " + Math.round(limits.maxBytes / (1024 * 1024)) + " MB per-file limit.");
    const reader = response.body?.getReader();
    if (reader) {
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), aborted]);
        if (done) break;
        armStall();
        length += value.byteLength;
        if (length > limits.maxBytes) { void reader.cancel().catch(() => undefined); throw tooBig(); }
        chunks.push(value);
        onProgress?.(length);
      }
    } else {
      const whole = new Uint8Array(await Promise.race([response.arrayBuffer(), aborted]));
      if (whole.byteLength > limits.maxBytes) throw tooBig();
      return whole;
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } catch (error) {
    if (timeoutMessage !== null) throw new WaitTimeoutError(timeoutMessage);
    throw error;
  } finally {
    callerSignal?.removeEventListener("abort", cancelFromCaller);
    clearTimeout(connectTimer);
    clearTimeout(totalTimer);
    if (stallTimer !== undefined) clearTimeout(stallTimer);
  }
}

/**
 * After a download fails because the connection itself is bad (no answer, stalled, offline), the next ones in the same
 * build would only wait out the same limit again. The gate says "do not bother" for a short while, then lets one try.
 */
export class ConnectionGate {
  private until = 0;
  private reason = "";

  blocked(now: number): string | null {
    return now < this.until ? this.reason : null;
  }

  trip(reason: string, now: number, forMs: number): void {
    this.until = now + forMs;
    this.reason = reason;
  }

  reset(): void {
    this.until = 0;
    this.reason = "";
  }
}
