import {mkdir, writeFile, readFile, readdir, copyFile} from "node:fs/promises";
import {basename, relative, resolve} from "node:path";
const dist = resolve("dist");
const out = resolve(dist, "server");
await mkdir(out,{recursive:true});
await mkdir(resolve(dist,".openai"),{recursive:true});
const assetEntries = [];
async function collect(folder) {
  for (const d of (await readdir(folder,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    if (d.name.startsWith(".") || d.isSymbolicLink()) continue;
    const f = resolve(folder,d.name);
    if (d.isDirectory() && ["css","js","icons","indicators","assets"].includes(d.name)) await collect(f);
    else if (d.isDirectory() && folder.startsWith(resolve(dist,"js")+"/") && d.name.match(/^[a-z-]+$/)) await collect(f);
    else if (d.isDirectory() && folder === resolve(dist,"js") && ["vendor","pine"].includes(d.name)) await collect(f);
    else if (d.isFile() && /\.(html|css|js|svg|png|webmanifest|json|pine)$/.test(basename(f)) && !/save-token/i.test(f))
      assetEntries.push(["/"+relative(dist,f), (await readFile(f)).toString("base64")]);
  }
}
await collect(dist);
for (const path of ["/index.html","/js/app.js","/js/vendor/klinecharts.min.js","/indicators/manifest.json","/sw.js"]) {
  if (!assetEntries.some(([url])=>url===path)) throw new Error(`Missing asset ${path}`);
}
await writeFile(resolve(out,"assets.mjs"),"export const assets=Object.assign(Object.create(null),"+JSON.stringify(Object.fromEntries(assetEntries))+");\n");
await copyFile("server/entry.mjs",resolve(out,"index.js"));
await copyFile("server/market.mjs",resolve(out,"market.mjs"));
await copyFile("server/relay-guard.mjs",resolve(out,"relay-guard.mjs"));
await copyFile("dist/js/public-research-data.js",resolve(out,"public-research-data.js"));
const researchSource=(await readFile("server/public-research.mjs","utf8")).replace("../dist/js/public-research-data.js","./public-research-data.js");
await writeFile(resolve(out,"public-research.mjs"),researchSource);
// Standalone/public repository builds do not contain a Site identity.
// The Sites packaging helper separately validates the tracked deployment manifest.
try { await copyFile(".openai/hosting.json",resolve(dist,".openai/hosting.json")); }
catch (error) { if(error.code!=="ENOENT")throw error; }
console.log(`Embedded ${assetEntries.length} browser assets.`);
