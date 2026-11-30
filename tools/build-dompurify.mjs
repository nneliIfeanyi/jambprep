import { build } from "esbuild";
import { copyFile } from "node:fs/promises";

await build({
  entryPoints: ["node_modules/dompurify/dist/purify.es.mjs"],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  legalComments: "inline",
  outfile: "assets/js/vendor/dompurify.js"
});
await copyFile("node_modules/dompurify/LICENSE", "assets/js/vendor/dompurify.LICENSE");
