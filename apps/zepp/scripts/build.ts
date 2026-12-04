import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const outDir = join(root, ".zeus");
const artifactsDir = join(root, "artifacts");

const entries = [
  ["src/watch/app.ts", "app.js"],
  ["src/watch/pages/home.ts", "page/home.js"],
  ["src/watch/pages/status.ts", "page/status.js"],
  ["src/watch/pages/lock.ts", "page/lock.js"],
  ["src/watch/pages/threads.ts", "page/threads.js"],
  ["src/watch/pages/thread.ts", "page/thread.js"],
  ["src/side-service/index.ts", "app-side/index.js"],
  ["src/settings/index.ts", "setting/index.js"],
] as const;

const targets = [
  { key: "round", deviceName: "Amazfit Active 2 (Round)" },
  { key: "square", deviceName: "Amazfit Active 2 (Square)" },
] as const;

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited ${result.status ?? 1}`);
  }
}

function stage(): void {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  mkdirSync(artifactsDir, { recursive: true });
  cpSync(join(root, "app.json"), join(outDir, "app.json"));
  cpSync(join(root, "assets"), join(outDir, "assets"), { recursive: true });
  writeFileSync(
    join(outDir, "package.json"),
    `${JSON.stringify({ name: "zpr-zepp-staged", private: true, type: "module", zeppos: true }, null, 2)}\n`
  );

  for (const [input, output] of entries) {
    mkdirSync(dirname(join(outDir, output)), { recursive: true });
    run(
      process.execPath,
      [
        "build",
        join(root, input),
        "--target=browser",
        "--format=esm",
        "--packages=bundle",
        "--external=@zos/*",
        `--outfile=${join(outDir, output)}`,
        "--sourcemap=none",
      ],
      root
    );
  }
}

// `name?.()` followed by another statement crashes QJSC 1.0.2 ("unconsistent stack size")
// once Zeus wraps the page in with(context). `zeus build` downlevels `?.` first and hides
// the bug; `zeus preview` does not. Member calls such as `a.b?.()` are unaffected.
const BARE_OPTIONAL_CALL = /(?:^|[^.\w$])[A-Za-z_$][\w$]*\?\.\(/;

function assertWatchBundlesExcludeZod(): void {
  const watchFiles = [
    "app.js",
    "page/home.js",
    "page/status.js",
    "page/lock.js",
    "page/threads.js",
    "page/thread.js",
  ];
  for (const file of watchFiles) {
    const path = join(outDir, file);
    const text = requireText(path);
    if (text.includes("ZodError") || text.includes("$Zod") || text.includes("zod/mini")) {
      throw new Error(`watch bundle unexpectedly contains zod: ${file}`);
    }
    const optionalCall = BARE_OPTIONAL_CALL.exec(text);
    if (optionalCall) {
      throw new Error(
        `watch bundle ${file} contains a bare optional call "${optionalCall[0].trim()}"; ` +
          "QJSC miscompiles it inside Zepp's with() wrapper during zeus preview. Use an if instead."
      );
    }
  }
}

function requireText(path: string): string {
  return readFileSync(path, "utf8");
}

function zabsInDist(): string[] {
  const dist = join(outDir, "dist");
  if (!existsSync(dist)) return [];
  return readdirSync(dist)
    .filter((name) => name.endsWith(".zab"))
    .map((name) => join(dist, name));
}

function buildTargets(): void {
  const zeus = join(root, "node_modules", ".bin", "zeus");
  for (const target of targets) {
    rmSync(join(outDir, "dist"), { recursive: true, force: true });
    run(zeus, ["build", "-t", target.deviceName], outDir);
    const zabs = zabsInDist();
    if (zabs.length === 0) {
      throw new Error(`zeus exited successfully but produced no dist/*.zab for ${target.key}`);
    }
    const source = zabs[0];
    if (!source) throw new Error(`missing zab path for ${target.key}`);
    const destination = join(artifactsDir, `${target.key}.zab`);
    cpSync(source, destination);
    console.log(`${target.key}.zab: ${statSync(destination).size} bytes`);
  }
}

stage();
assertWatchBundlesExcludeZod();
buildTargets();
