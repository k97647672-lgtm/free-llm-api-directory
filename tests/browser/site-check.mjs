import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const baseURL = process.env.SITE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const errors = [];
const badAssets = [];

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    const url = new URL(response.url());
    if (response.status() >= 400 && !url.pathname.startsWith("/api/")) {
      badAssets.push(`${response.status()} ${url.pathname}`);
    }
  });

  const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 30000 });
  assert.ok(response && response.ok(), `Homepage did not load successfully: ${response?.status()}`);
  assert.equal(await page.title(), "Free LLM API Directory");

  const accountButton = page.locator("#accountButton");
  await accountButton.waitFor({ state: "visible" });
  assert.match((await accountButton.innerText()).trim(), /sign in|account/i);

  await accountButton.click();
  const dialog = page.locator("#authDialog");
  await dialog.waitFor({ state: "visible" });
  assert.equal(await dialog.evaluate(element => element.open), true);
  assert.equal((await page.locator("#authTitle").innerText()).trim(), "Welcome back");

  await page.locator("#authSignupTab").click();
  assert.equal((await page.locator("#authTitle").innerText()).trim(), "Create your account");
  assert.equal((await page.locator("#authSubmit").innerText()).trim(), "Create account");
  assert.equal(await page.locator("#authPassword").getAttribute("minlength"), "12");

  await page.locator("#authLoginTab").click();
  assert.equal((await page.locator("#authTitle").innerText()).trim(), "Welcome back");
  await page.locator("#authClose").click();
  await dialog.waitFor({ state: "hidden" });

  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/site-desktop.png", fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const mobileLayout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    overflowingElements: [...document.querySelectorAll("body *")].map(element => {
      const rect = element.getBoundingClientRect();
      return { tag: element.tagName, id: element.id, className: typeof element.className === "string" ? element.className : "", left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) };
    }).filter(element => {
      const rect = element.getBoundingClientRect();
      const clipped = element.closest(".table-wrap, .discovered-comparison");
      return !clipped && rect.width > 0 && (rect.right > window.innerWidth + 1 || rect.left < -1);
    }).map(element => {
      const rect = element.getBoundingClientRect();
      return { tag: element.tagName, id: element.id, className: typeof element.className === "string" ? element.className : "", left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) };
    }).sort((a, b) => b.right - a.right).slice(0, 20),
    accountButtonVisible: (() => {
      const element = document.querySelector("#accountButton");
      return !!element && element.getBoundingClientRect().width > 0;
    })(),
    menuVisible: (() => {
      const element = document.querySelector("#menu");
      return !!element && getComputedStyle(element).display !== "none";
    })()
  }));
  console.log("Mobile layout diagnostics:", JSON.stringify(mobileLayout, null, 2));
  assert.ok(mobileLayout.accountButtonVisible, "Sign-in entry point is not visible on mobile");
  assert.ok(mobileLayout.menuVisible, "Mobile navigation control is not visible");
  assert.ok(
    mobileLayout.documentWidth <= mobileLayout.viewportWidth + 2,
    `Mobile page overflows horizontally: ${mobileLayout.documentWidth}px > ${mobileLayout.viewportWidth}px`
  );
  await page.screenshot({ path: "artifacts/site-mobile.png", fullPage: true });

  assert.deepEqual(errors, [], `Uncaught browser errors: ${errors.join("; ")}`);
  assert.deepEqual(badAssets, [], `Missing page assets: ${badAssets.join("; ")}`);

  console.log("Website browser checks passed.");
  console.log(JSON.stringify({ url: baseURL, mobileLayout, pageErrors: errors.length, failedAssets: badAssets.length }, null, 2));
} finally {
  await browser.close();
}
