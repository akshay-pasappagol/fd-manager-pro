// Copies public/ to dist/ and stamps the release version into it
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const commit = process.env.GIT_SHA || execSync("git rev-parse HEAD").toString().trim();
// Releases use their tag. Other builds use the date and commit.
const version = process.env.APP_VERSION || `${new Date().toISOString().slice(0, 10)}-${commit.slice(0, 7)}`;

rmSync("dist", { recursive: true, force: true });
cpSync("public", "dist", { recursive: true });
for (const file of ["dist/index.html", "dist/sw.js"]) {
  const text = readFileSync(file, "utf8");
  if (!text.includes("__VERSION__")) throw new Error(`${file} has no __VERSION__ marker`);
  writeFileSync(file, text.replaceAll("__VERSION__", version));
}
writeFileSync("dist/version.json", JSON.stringify({ version, commit }) + "\n");
console.log(`Built ${version}`);
