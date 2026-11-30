import { build } from "esbuild";
import { copyFile } from "node:fs/promises";

await build({
  entryPoints: ["tools/pptx-entry.js"],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  legalComments: "linked",
  outfile: "assets/js/vendor/pptx.js"
});
await copyFile("node_modules/pptxgenjs/LICENSE", "assets/js/vendor/pptxgenjs.LICENSE");
await copyFile("node_modules/jszip/LICENSE.markdown", "assets/js/vendor/jszip.LICENSE");
