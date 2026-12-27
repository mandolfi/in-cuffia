// QA visiva locale: screenshot mobile/desktop EN/IT/DE + flussi demo.
// Uso: npm run build && npm start (in un terminale), poi node scripts/qa-screenshots.mjs
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.QA_BASE ?? "http://localhost:3000";
const OUT = new URL("../docs/qa/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/opt/meta-chromium/chrome",
  args: ["--no-sandbox"],
});
const errors = [];

async function page(viewport) {
  const ctx = await browser.newContext({ viewport, locale: "en-GB" });
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  p.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, p };
}
const shot = async (p, name) => { await p.screenshot({ path: `${OUT}${name}.png`, fullPage: false }); console.log("shot", name); };

// --- Mobile EN (default): home -> setup -> preview -> demo tour -> free -> settings
{
  const { ctx, p } = await page({ width: 390, height: 844 });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await shot(p, "01-home-en-mobile");
  await p.getByRole("button", { name: /Plan the walk/ }).first().click();
  await p.waitForTimeout(400);
  await shot(p, "02-setup-en-mobile");
  await p.getByRole("button", { name: "Plan the walk", exact: true }).click();
  await p.waitForSelector("text=Your walk:", { timeout: 20000 });
  await p.waitForTimeout(2500); // tile mappa
  await shot(p, "03-preview-en-mobile");
  await p.getByRole("button", { name: /Simulated demo/ }).click();
  await p.waitForTimeout(3500); // demo avanza, prima tappa raccontata
  await shot(p, "04-tour-demo-en-mobile");
  const body = await p.locator("body").innerText();
  console.log("tour has narration card:", /curated story|generated with your ai/i.test(body));
  console.log("tour has music controls:", /background music/i.test(body));
  await p.getByRole("button", { name: "End", exact: true }).click();
  await p.waitForTimeout(400);
  await p.getByRole("button", { name: /Demo from home/ }).click();
  await p.waitForTimeout(3500);
  await shot(p, "05-free-demo-en-mobile");
  const freeBody = await p.locator("body").innerText();
  console.log("free has detour suggestions:", /worth a detour/i.test(freeBody));
  await p.getByRole("button", { name: "End", exact: true }).click();
  await p.getByRole("button", { name: /AI settings/ }).first().click();
  await p.waitForTimeout(400);
  await shot(p, "06-settings-en-mobile");
  await ctx.close();
}

// --- Mobile IT + DE home
for (const [lang, file] of [["IT", "07-home-it-mobile"], ["DE", "08-home-de-mobile"]]) {
  const { ctx, p } = await page({ width: 390, height: 844 });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: lang, exact: true }).click();
  await p.waitForTimeout(500);
  await shot(p, file);
  await ctx.close();
}

// --- Desktop EN home
{
  const { ctx, p } = await page({ width: 1280, height: 900 });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await shot(p, "09-home-en-desktop");
  await ctx.close();
}

await browser.close();
console.log("console errors:", errors.length ? errors.slice(0, 10) : "none");
