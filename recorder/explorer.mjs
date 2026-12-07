// Records the touch and refund transactions on Solana Explorer (devnet), scrolled to the program logs.
import { chromium } from "playwright";
import fs from "fs"; import path from "path";
const sigs = process.argv.slice(2);
const OUT = path.resolve("out"); fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ headless: true, args: ["--hide-scrollbars"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, recordVideo: { dir: OUT, size: { width: 1600, height: 900 } }, colorScheme: "dark" });
const p = await ctx.newPage();
const t0 = Date.now(); const ev = [];
const mark = (n) => { ev.push({ name: n, t: (Date.now() - t0) / 1000 }); console.log(n, ev.at(-1).t); };
for (const [i, sig] of sigs.entries()) {
  await p.goto(`https://explorer.solana.com/tx/${sig}?cluster=devnet`, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("text=Overview", { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(2500);
  mark(`tx${i}-top`);
  await p.waitForTimeout(3500);
  const logs = p.locator("text=Program Instruction Logs").first();
  if (await logs.count()) { await logs.scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy({ top: -80, behavior: "smooth" })); }
  await p.waitForTimeout(1500);
  mark(`tx${i}-logs`);
  await p.waitForTimeout(5000);
}
mark("end");
const v = p.video(); await ctx.close(); await b.close();
const f = path.join(OUT, `explorer-${Date.now()}.webm`); fs.renameSync(await v.path(), f);
fs.writeFileSync(path.join(OUT, "explorer-events.json"), JSON.stringify(ev, null, 2));
console.log("saved", f);
