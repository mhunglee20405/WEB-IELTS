import { expect, test } from "@playwright/test";

test("shows a single responsive lockup, a sticky home link and the correct print logo", async ({ page }) => {
  await page.goto("/login");
  const home = page.locator('header a[href="/"] img:visible');
  const hero = page.locator(".rise-lockup img:visible");
  await expect(home).toHaveAttribute("src", "/brand/wordmark-white.svg");
  await expect(home).toHaveCSS("height", "28px");
  await expect(hero).toHaveAttribute("src", "/brand/full-slogan-white.svg");
  await expect(hero).toHaveCSS("width", "440px");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/icons\/og-image\.png$/);

  await page.setViewportSize({ width: 320, height: 560 });
  await expect(home).toHaveCSS("height", "24px");
  await expect(hero).toHaveAttribute("src", "/brand/full-slogan-white.svg");
  for (const width of [239, 240]) {
    await page.locator(".rise-lockup").evaluate((element, size) => {
      element.style.width = size + "px";
    }, width);
    await expect(hero).toHaveAttribute("src", width === 239 ? "/brand/main-white.svg" : "/brand/full-slogan-white.svg");
  }

  const footer = page.locator("footer img");
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeInViewport();
  await expect(footer).toHaveAttribute("src", "/brand/main-white.svg");
  await expect(home).toBeInViewport();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-rise-logo] img:visible")).toHaveAttribute("src", "/brand/wordmark-black.svg");
});

test("uses the right artwork on status pages in light, eye and dark themes", async ({ page }) => {
  await page.goto("/login");
  for (const [url, theme] of [["/missing-rise-page", "light"], ["/maintenance", "eye"], ["/maintenance", "dark"]] as const) {
    await page.evaluate((mode) => localStorage.setItem("web_ielts_theme", mode), theme);
    await page.goto(url);
    const color = theme === "dark" ? "white" : "black";
    await expect(page.locator("header img:visible")).toHaveAttribute("src", `/brand/wordmark-${color}.svg`);
    await expect(page.locator("main img:visible")).toHaveAttribute("src", `/brand/main-${color}.svg`);
  }
});
