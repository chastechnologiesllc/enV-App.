import assert from "node:assert/strict";
import test from "node:test";
import { abortable, ConnectionGate, fetchBytesBounded, withTimeout, withTimeoutOr, WaitTimeoutError } from "./bounded-wait.ts";

const LIMITS = { connectMs: 40, stallMs: 40, totalMs: 200, maxBytes: 1024 };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function streamOf(chunks: Uint8Array[], gapMs = 0, hangAfter = false): Response {
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (index < chunks.length) {
        if (gapMs > 0) await sleep(gapMs);
        controller.enqueue(chunks[index++]);
      } else if (hangAfter) {
        await new Promise(() => undefined);
      } else {
        controller.close();
      }
    },
  });
  return new Response(body, { status: 200 });
}

// a fetch that honours its abort signal, like the real one
const fetchThatNeverAnswers = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });

test("a normal download returns every byte", async () => {
  const bytes = await fetchBytesBounded("https://x/a.glb", {}, LIMITS, undefined, async () => streamOf([new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]));
  assert.deepEqual([...bytes], [1, 2, 3, 4, 5]);
});

test("caller cancellation aborts the underlying download and rejects as AbortError", async () => {
  const caller = new AbortController();
  let requestSignal: AbortSignal | null | undefined;
  const pending = fetchBytesBounded("https://x/a.glb", { signal: caller.signal }, LIMITS, undefined, (_url, init) => {
    requestSignal = init?.signal;
    return new Promise<Response>((_resolve, reject) => {
      requestSignal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    });
  });
  caller.abort();
  await assert.rejects(pending, (error: unknown) => error instanceof Error && error.name === "AbortError");
  assert.equal(requestSignal?.aborted, true);
});

test("the check sees the response first and can stop the download", async () => {
  let read = false;
  await assert.rejects(
    fetchBytesBounded("https://x/a.glb", {}, LIMITS, (response) => { if (response.status !== 200) throw new Error("HTTP " + response.status); read = true; throw new Error("stop here"); }, async () => streamOf([new Uint8Array([1])])),
    /stop here/,
  );
  assert.equal(read, true);
});

test("a server that never answers ends with a clear time-out", async () => {
  await assert.rejects(
    fetchBytesBounded("https://x/a.glb", {}, LIMITS, undefined, fetchThatNeverAnswers),
    (error: unknown) => error instanceof WaitTimeoutError && error.name === "TimeoutError" && /did not answer within 1 second/.test(error.message),
  );
});

test("a download that starts and then goes quiet ends with a stall time-out", async () => {
  await assert.rejects(
    fetchBytesBounded("https://x/a.glb", {}, LIMITS, undefined, async () => streamOf([new Uint8Array([1, 2])], 0, true)),
    (error: unknown) => error instanceof WaitTimeoutError && /stopped for 1 second/.test(error.message),
  );
});

test("a slow trickle that keeps arriving still stops at the total limit", async () => {
  const chunks = Array.from({ length: 100 }, () => new Uint8Array([7]));
  await assert.rejects(
    fetchBytesBounded("https://x/a.glb", {}, { ...LIMITS, stallMs: 500, totalMs: 80 }, undefined, async () => streamOf(chunks, 15)),
    (error: unknown) => error instanceof WaitTimeoutError && /took longer than 1 second/.test(error.message),
  );
});

test("a file over the size limit is refused", async () => {
  await assert.rejects(
    fetchBytesBounded("https://x/a.glb", {}, { ...LIMITS, maxBytes: 4 }, undefined, async () => streamOf([new Uint8Array(3), new Uint8Array(3)])),
    /larger than the/,
  );
});

test("an ordinary network failure passes through unchanged", async () => {
  await assert.rejects(
    fetchBytesBounded("https://x/a.glb", {}, LIMITS, undefined, async () => { throw new TypeError("Failed to fetch"); }),
    (error: unknown) => error instanceof TypeError && error.message === "Failed to fetch",
  );
});

test("withTimeout and withTimeoutOr stop waiting for something that never finishes", async () => {
  await assert.rejects(withTimeout(new Promise(() => undefined), 20, "too slow"), /too slow/);
  assert.equal(await withTimeoutOr(new Promise<string>(() => undefined), 20, "unknown"), "unknown");
  assert.equal(await withTimeout(Promise.resolve(5), 50, "x"), 5);
  assert.equal(await withTimeoutOr(Promise.resolve("known"), 50, "unknown"), "known");
});

test("abortable ends the wait at once on cancel and hands a late result over for clean-up", async () => {
  const controller = new AbortController();
  let release: (value: string) => void = () => undefined;
  const slow = new Promise<string>((resolve) => { release = resolve; });
  const late: string[] = [];
  const waiting = abortable(slow, controller.signal, (value) => late.push(value));
  controller.abort();
  await assert.rejects(waiting, (error: unknown) => error instanceof Error && error.name === "AbortError");
  release("finished anyway");
  await sleep(5);
  assert.deepEqual(late, ["finished anyway"]);
});

test("abortable passes the result through when nobody cancels, and an already-cancelled signal rejects", async () => {
  const controller = new AbortController();
  assert.equal(await abortable(Promise.resolve(3), controller.signal), 3);
  controller.abort();
  await assert.rejects(abortable(new Promise(() => undefined), controller.signal), (error: unknown) => error instanceof Error && error.name === "AbortError");
  assert.equal(await abortable(Promise.resolve("no signal"), undefined), "no signal");
});

test("the connection gate blocks for a while after a failure and opens again", () => {
  const gate = new ConnectionGate();
  assert.equal(gate.blocked(1000), null);
  gate.trip("no answer", 1000, 500);
  assert.equal(gate.blocked(1200), "no answer");
  assert.equal(gate.blocked(1500), null);
  gate.trip("again", 2000, 500);
  gate.reset();
  assert.equal(gate.blocked(2100), null);
});
