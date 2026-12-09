const { test, expect } = require("@playwright/test");

const BASE = "https://najmaldeen-alt.github.io/funiyoon-directory-/";

test.describe("Public website browser smoke tests", () => {
  test("homepage renders Arabic RTL structure and SEO metadata", async ({ page }) => {
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));

    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveTitle(/دليل الفنيين والحرفيين/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /دليل مجاني/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", BASE);
    await expect(page.locator("#searchForm")).toBeVisible();
    await expect(page.locator("#directory")).toBeVisible();
    await expect(page.locator("#categoryGrid .category")).toHaveCount(12);
    await expect(page.locator("#loading")).toBeHidden({ timeout: 20000 });
    await expect(page.locator("#workers")).toBeVisible();
    expect(pageErrors, "Uncaught browser JavaScript errors").toEqual([]);
  });

  test("search, category selection, reset and mobile navigation respond", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await expect(page.locator("#loading")).toBeHidden({ timeout: 20000 });

    await page.locator("#q").fill("سباك");
    await expect(page.locator("#resetSearchBtn")).toBeVisible();
    await page.locator("#searchBtn").click();

    await page.locator('#categoryGrid .category[data-cat="كهرباء"]').click();
    await expect(page.locator('#categoryGrid .category[data-cat="كهرباء"]')).toHaveClass(/active/);

    await page.locator("#resetSearchBtn").click();
    await expect(page.locator("#q")).toHaveValue("");
    await expect(page.locator("#cat")).toHaveValue("");

    await page.locator("#menuBtn").click();
    await expect(page.locator("#menuBtn")).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#nav")).toHaveClass(/open/);
    await page.locator('#nav a[href="#about"]').click();
    await expect(page.locator("#menuBtn")).toHaveAttribute("aria-expanded", "false");
  });

  test("technician portal exposes signup/login/recovery forms without submitting data", async ({ page }) => {
    await page.goto(BASE + "technician.html", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#signupForm")).toBeVisible();
    await expect(page.locator("#loginForm")).toBeHidden();
    await page.locator("#showLogin").click();
    await expect(page.locator("#loginForm")).toBeVisible();
    await expect(page.locator("#signupForm")).toBeHidden();
    await page.locator("#showSignup").click();
    await expect(page.locator("#signupForm")).toBeVisible();
    await expect(page.locator("#recoveryForm")).toBeHidden();

    await page.locator("#showLogin").click();
    await expect(page.locator("#resetPassword")).toBeVisible();
    await expect(page.locator("#recoveryForm")).toHaveCount(1);
    await expect(page.locator("#recoveryPassword")).toHaveAttribute("type", "password");
    await expect(page.locator("#recoveryConfirm")).toHaveAttribute("type", "password");
  });

  test("admin dashboard remains protected before authentication", async ({ page }) => {
    await page.goto(BASE + "admin.html", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#loginBox")).toBeVisible();
    await expect(page.locator("#dashboard")).toBeHidden();
    await expect(page.locator("#email")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();
  });

  test("public local guide responds and remains intentionally noindex", async ({ page }) => {
    await page.goto(BASE + "north-riyadh.html", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator("body")).toBeVisible();
  });
});
