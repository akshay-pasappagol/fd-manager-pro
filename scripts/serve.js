// Small static server for local use and browser tests. Serves dist/ under a subfolder, as GitHub Pages does.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const base = "/fd-manager-pro/";
const port = Number(process.env.PORT || 4173);
const folder = process.env.SITE_FOLDER || "dist";
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  if (!path.startsWith(base)) {
    response.writeHead(302, { Location: base }).end();
    return;
  }
  const file = normalize(path.slice(base.length)).replace(/^(\.\.[/\\])+/, "");
  const name = file === "." || file === "" ? "index.html" : file;
  try {
    const body = await readFile(join(folder, name));
    response.writeHead(200, { "Content-Type": types[extname(name)] || "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}${base}`));
