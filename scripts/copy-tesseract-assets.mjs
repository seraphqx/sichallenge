/**
 * Copies Tesseract's worker, WASM cores, and English model into same-origin
 * public assets so OCR does not depend on third-party runtime asset hosts.
 */
import { cp, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = path.join(projectRoot, "public", "tesseract");
const coreSource = path.join(projectRoot, "node_modules", "tesseract.js-core");
const coreTarget = publicRoot;
const languageSource = path.join(
  projectRoot,
  "node_modules",
  "@tesseract.js-data",
  "eng",
  "4.0.0",
  "eng.traineddata.gz"
);
const languageTarget = path.join(publicRoot, "lang");

await mkdir(languageTarget, { recursive: true });
await cp(
  path.join(projectRoot, "node_modules", "tesseract.js", "dist", "worker.min.js"),
  path.join(publicRoot, "worker.min.js")
);

const coreFiles = (await readdir(coreSource)).filter(
  (file) =>
    file.startsWith("tesseract-core") &&
    (file.endsWith(".js") || file.endsWith(".wasm"))
);
if (coreFiles.length === 0) {
  throw new Error("No Tesseract WASM core assets were found in node_modules.");
}
await Promise.all(
  coreFiles.map((file) => cp(path.join(coreSource, file), path.join(coreTarget, file)))
);
await cp(languageSource, path.join(languageTarget, "eng.traineddata.gz"));

console.log(`Prepared local Tesseract assets (${coreFiles.length} core files).`);
