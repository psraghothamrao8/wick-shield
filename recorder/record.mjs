// Records one real, unedited session of the Wick Shield devnet app.
// node record.mjs <weeklyMarket> <demoMarket>   -> out/demo-<ts>.webm + out/events.json
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const [weekly, demo] = process.argv.slice(2);
const OUT = path.resolve("out");
fs.mkdirSync(OUT, { recursive: true });
const W = 1600, H = 900;

const browser = await chromium.launch({ headless: true, args: ["--force-color-profile=srgb", "--hide-scrollbars"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: OUT, size: { width: W, height: H } } });
const t0 = Date.now();
const events = [];
const mark = (name, extra = {}) => { const e = { name, t: (Date.now() - t0) / 1000, ...extra }; events.push(e); console.log(e.t.toFixed(1).padStart(6), name, JSON.stringify(extra)); fs.writeFileSync(path.join(OUT, "events.json"), JSON.stringify(events, null, 2)); };
const page = await ctx.newPage();
const pause = (s) => page.waitForTimeout(s * 1000);
const smooth = async (y) => { await page.evaluate((y) => window.scrollTo({ top: y, behavior: "smooth" }), y); await pause(1.1); };
const yOf = async (sel) => page.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().top + window.scrollY - 40, sel);
const coverBtn = (market) => page.locator(`.cover:has-text("${market.slice(0, 4)}…${market.slice(-4)}")`);

await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
mark("loaded");
// let the Pyth line build up a little
await page.waitForFunction(() => document.querySelectorAll(".chart svg path").length >= 2, null, { timeout: 180000 });
await pause(5);
mark("hero");

// Position
await smooth(await yOf("#position"));
mark("position");
await pause(1.2);
await page.fill("#margin", "");
await page.type("#margin", "20", { delay: 140 });
await pause(1.5);

// Cover at the liquidation price (weekly)
await smooth(await yOf("#position") + 760);
mark("covers");
await coverBtn(weekly).click();
await pause(2.2);
mark("weekly-quote", { text: await page.locator(".big").first().innerText() });
await page.locator("button.btn", { hasText: /Insure for|Add more cover/ }).click();
mark("insure-weekly-click");
await page.waitForFunction(() => /Covered|failed|Error/i.test(document.querySelector(".toast")?.textContent ?? ""), null, { timeout: 90000 });
mark("insure-weekly-done", { text: await page.locator(".toast").innerText() });
await pause(3);

// The tight demo strike, so a real tick touches it on camera
await coverBtn(demo).click();
await pause(1.8);
mark("demo-quote", { text: await page.locator(".big").first().innerText() });
const before = await page.locator(".receipts li").count();
await page.locator("button.btn", { hasText: /Insure for|Add more cover/ }).click();
mark("insure-demo-click");
await page.waitForFunction((n) => document.querySelectorAll(".receipts li").length > n, before, { timeout: 90000 });
mark("insure-demo-done");
await pause(2);

// Watch the chart until the page latches the touch
await smooth(0);
mark("watching");
await page.waitForFunction(() => document.body.innerText.includes("Touch latched"), null, { timeout: 12 * 60 * 1000 });
mark("latched");
await pause(4);

// Instant refund
await smooth(await yOf(".status") - 60);
await pause(1.5);
mark("status");
await page.locator("button.btn", { hasText: /Take refund/ }).click();
mark("refund-click");
await page.waitForFunction(() => document.querySelector(".toast")?.textContent?.includes("Refund paid"), null, { timeout: 60000 });
mark("refund-done", { text: await page.locator(".toast").innerText() });
await pause(4);

// Receipts on Solscan
const receipts = await page.$$eval(".receipts a", (as) => as.map((a) => ({ label: a.closest("li").firstChild.textContent, href: a.href })));
mark("receipts", { receipts });
const touch = receipts.find((r) => r.label.includes("Touch")) ?? receipts[0];
await page.goto(touch.href, { waitUntil: "domcontentloaded" });
mark("solscan-touch");
await pause(9);
const refund = receipts.find((r) => r.label.includes("Refund"));
if (refund) { await page.goto(refund.href, { waitUntil: "domcontentloaded" }); mark("solscan-refund"); await pause(8); }
mark("end");

const video = page.video();
await ctx.close();
await browser.close();
const vp = await video.path();
const final = path.join(OUT, `demo-${Date.now()}.webm`);
fs.renameSync(vp, final);
mark("saved", { file: final });
