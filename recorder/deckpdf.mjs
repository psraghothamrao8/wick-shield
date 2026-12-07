// Exports deck/index.html to a 1920x1080-per-page PDF and one PNG per slide.
import { chromium } from "playwright";
import path from "path"; import fs from "fs"; import { pathToFileURL } from "url";
const deck = path.resolve("../deck/index.html");
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto(pathToFileURL(deck).href, { waitUntil: "networkidle" });
await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: path.resolve("../deck/wick-shield-deck.pdf"), width: "1920px", height: "1080px", printBackground: true, preferCSSPageSize: true });
fs.mkdirSync(path.resolve("../deck/png"), { recursive: true });
const n = await p.locator(".slide").count();
for (let i = 0; i < n; i++) await p.locator(".slide").nth(i).screenshot({ path: path.resolve(`../deck/png/slide-${i + 1}.png`) });
await b.close();
console.log("pdf +", n, "pngs");
