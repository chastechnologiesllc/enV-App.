/** Draws animal pictures off the main thread, so the screen stays responsive. */
import { renderSprite } from "./sprite.ts";
import type { AnimalSpec } from "./sprite.ts";

interface Job {
  id: number;
  spec: AnimalSpec;
  width: number;
  height: number;
  index: number;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Job>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = ({ data }) => {
  try {
    const { rgba } = renderSprite(data.spec, data.width, data.height, data.index);
    scope.postMessage({ id: data.id, rgba }, [rgba.buffer]);
  } catch (error) {
    scope.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
