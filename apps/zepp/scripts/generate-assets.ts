import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { OrbSize, OrbTone } from "../src/watch/lib/asset-catalog";
import {
  BUTTONS,
  buttonAsset,
  CHECK_SIZE,
  checkAsset,
  DOT_SIZE,
  DOT_TONES,
  dotAsset,
  GLOW_FACTOR,
  glowAsset,
  ORB_SIZES,
  orbAsset,
} from "../src/watch/lib/asset-catalog";
import { makeScreenScale } from "../src/watch/lib/screen-scale";
import { drawButton, drawCheck, drawDot, drawGlow, drawOrb } from "./assets/draw";
import type { RgbaImage } from "./assets/png";
import { encodePng } from "./assets/png";

// Assets are authored at each target's app.json designWidth: Zeus resizes them to the
// device itself (round 480 → 466 px), so rendering at device size would shrink them twice.
// The square target's designWidth already equals its 390 px screen, so it is not resized.
const TARGETS = [
  { dir: "round.r", width: 480, height: 480 },
  { dir: "square.s", width: 390, height: 450 },
] as const;

const ORB_VARIANTS: ReadonlyArray<{ size: OrbSize; tone: OrbTone }> = [
  { size: "lg", tone: "ember" },
  { size: "md", tone: "ember" },
  { size: "sm", tone: "ember" },
  { size: "lg", tone: "error" },
];

const root = resolve(new URL("..", import.meta.url).pathname);

export function renderTarget(width: number, height: number): Map<string, RgbaImage> {
  const { s } = makeScreenScale(width, height);
  const files = new Map<string, RgbaImage>();
  for (const { size, tone } of ORB_VARIANTS) {
    const diameter = s(ORB_SIZES[size]);
    files.set(orbAsset(size, tone), drawOrb(diameter, tone));
    files.set(glowAsset(size, tone), drawGlow(diameter, s(ORB_SIZES[size] * GLOW_FACTOR), tone));
  }
  for (const [name, spec] of Object.entries(BUTTONS) as Array<
    [keyof typeof BUTTONS, (typeof BUTTONS)[keyof typeof BUTTONS]]
  >) {
    for (const pressed of [false, true]) {
      files.set(
        buttonAsset(name, pressed),
        drawButton(s(spec.size), spec.icon, spec.tone, pressed)
      );
    }
  }
  for (const tone of DOT_TONES) files.set(dotAsset(tone), drawDot(s(DOT_SIZE), tone));
  files.set(checkAsset(), drawCheck(s(CHECK_SIZE)));
  return files;
}

function main(): void {
  let total = 0;
  for (const target of TARGETS) {
    const uiDir = join(root, "assets", target.dir, "ui");
    rmSync(uiDir, { recursive: true, force: true });
    mkdirSync(uiDir, { recursive: true });
    let bytes = 0;
    for (const [path, image] of renderTarget(target.width, target.height)) {
      const png = encodePng(image);
      writeFileSync(join(root, "assets", target.dir, path), png);
      bytes += png.length;
    }
    total += bytes;
    console.log(`${target.dir}: ${readdirSync(uiDir).length} images, ${bytes} bytes`);
  }
  console.log(`total: ${total} bytes`);
}

if (import.meta.main) main();
