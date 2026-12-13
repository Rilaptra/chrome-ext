#!/usr/bin/env bun
import { cpSync, mkdirSync, rmSync, watch } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");

async function build() {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });

  const result = await Bun.build({
    entrypoints: [join(root, "src/content.ts")],
    outdir: dist,
    root: join(root, "src"),
    target: "browser",
    minify: true,
  });

  if (!result.success) {
    console.error("❌ Build gagal:\n", result.logs);
    process.exit(1);
  }

  cpSync(join(dist, "content.js"), join(root, "content.js"));
  cpSync(join(root, "manifest.json"), join(dist, "manifest.json"));
  console.log("✅ Build sukses → dist/ + content.js");
}

await build();

if (process.argv.includes("--watch")) {
  console.log("👀 Watch aktif. Ingat: tiap rebuild harus reload extension di chrome://extensions + refresh tab z.ai");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(build, 200);
  };
  try {
    watch(join(root, "src"), { recursive: true }, rebuild);
  } catch {
    console.warn("fs.watch recursive gak didukung di platform ini");
  }
  watch(root, (_, f) => {
    if (f === "manifest.json") rebuild();
  });
}