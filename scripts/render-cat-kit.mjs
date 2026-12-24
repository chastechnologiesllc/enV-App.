// Renders the cat kit to PNG files:  node --experimental-strip-types scripts/render-cat-kit.mjs [outDir] '{"coat":"ginger","turn":90}'
import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { renderCat } from "../src/lib/scene-studio/kits/cat.ts";

export function png({ width, height, rgba }) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    Buffer.from(rgba.buffer, y * width * 4, width * 4).copy(rows, y * (width * 4 + 1) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const [, , outDir = "cat-preview", json = "{}"] = process.argv;
mkdirSync(outDir, { recursive: true });
const started = Date.now();
const picture = renderCat(JSON.parse(json), { width: 900, height: 900 });
writeFileSync(`${outDir}/cat.png`, png(picture));
console.log(picture.request, picture.notes, `${((Date.now() - started) / 1000).toFixed(1)}s`);
