import { build } from "esbuild";
import { copyFile } from "node:fs/promises";

await build({
  entryPoints: ["node_modules/choices.js/public/assets/scripts/choices.mjs"],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  legalComments: "inline",
  banner: { js: "/*! Includes Fuse.js v7.0.0, Copyright (c) 2023 Kiro Risk, Apache-2.0; see fuse.LICENSE. */" },
  outfile: "assets/js/vendor/choices.js"
});
await copyFile("node_modules/choices.js/public/assets/styles/choices.min.css", "assets/css/choices.min.css");
await copyFile("node_modules/choices.js/LICENSE", "assets/js/vendor/choices.LICENSE");
await copyFile("node_modules/fuse.js/LICENSE", "assets/js/vendor/fuse.LICENSE");
