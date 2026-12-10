import { copyFile } from "node:fs/promises";

await copyFile("node_modules/bootstrap/dist/css/bootstrap.min.css", "assets/css/bootstrap.min.css");
await copyFile("node_modules/bootstrap/LICENSE", "assets/css/bootstrap.LICENSE");
