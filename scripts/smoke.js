// Checks a deployed site: node scripts/smoke.js <url> [expected commit]
const [site, commit] = process.argv.slice(2);
if (!site) throw new Error("Usage: node scripts/smoke.js <url> [commit]");
const base = site.endsWith("/") ? site : `${site}/`;
const get = (path) => fetch(`${base}${path}?check=${Date.now()}`, { signal: AbortSignal.timeout(10_000) });

const check = async () => {
  const version = await (await get("version.json")).json();
  if (commit && version.commit !== commit) throw new Error(`still serving ${version.version}`);
  const files = ["", "styles.css", "js/app.js", "js/calc.js", "js/vault.js", "sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
  await Promise.all(
    files.map(async (file) => {
      const response = await get(file);
      if (!response.ok) throw new Error(`${file || "index.html"} returned ${response.status}`);
    }),
  );
  if (!(await (await get("")).text()).includes("FD Manager Pro")) throw new Error("unexpected page content");
  return version.version;
};

// A new deployment can take a minute or two to reach every server
for (let attempt = 1; ; attempt++) {
  try {
    console.log(`${base} is live with version ${await check()}`);
    break;
  } catch (error) {
    if (attempt === 18) throw error;
    console.log(`Attempt ${attempt}: ${error.message}. Trying again in 10 seconds.`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
}
