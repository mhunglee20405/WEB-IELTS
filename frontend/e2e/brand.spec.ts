import { expect, test } from "@playwright/test";

test("renders 1:1 Option 2 animated monogram login stage, spotlight tracking and print wordmark", async ({
  page,
}) => {
  await page.goto("/login");

  const stage = page.locator(".opt2-stage");
  await expect(stage).toBeVisible();
  await expect(page.locator("header")).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    /\/icons\/og-image\.png$/,
  );

  // Desktop animated SVG choreography layers from Option2.dc.html
  await expect(page.locator(".opt2-lim")).toHaveCount(4);
  await expect(page.locator(".opt2-mv .opt2-echo")).toHaveCount(4);
  await expect(page.locator(".opt2-mv .opt2-tr")).toHaveCount(1);
  await expect(page.locator(".opt2-mv .opt2-fill")).toHaveCount(1);
  await expect(page.locator(".opt2-ise")).toHaveCount(1);
  await expect(page.locator(".opt2-slog")).toHaveCount(1);
  await expect(page.locator(".opt2-zip")).toHaveCount(1);
  await expect(page.locator(".opt2-spot")).toHaveCount(1);
  await expect(page.locator(".opt2-sg")).toHaveText("Rise Beyond Limits.");

  await page.mouse.move(320, 260);
  const spotlightCoords = await stage.evaluate((el) => ({
    x: el.style.getPropertyValue("--x"),
    y: el.style.getPropertyValue("--y"),
  }));
  expect(spotlightCoords.x).toMatch(/px$/);
  expect(spotlightCoords.y).toMatch(/px$/);

  // Wait for the 3.3s choreography to complete and verify settled end-state & auto-focus
  await expect(page.locator("#email")).toBeFocused({ timeout: 5000 });
  await expect(page.locator(".opt2-sg")).toHaveCSS("opacity", "1");

  // Mobile (< 900px) responsive animated monogram header
  await page.setViewportSize({ width: 320, height: 560 });
  await expect(page.locator(".opt2-mob-sg")).toBeVisible();

  // Print mode hides dark canvas and displays black wordmark
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-rise-logo] img:visible")).toHaveAttribute(
    "src",
    "/brand/wordmark-black.svg",
  );
});

test("shows sticky home link, responsive lockup, footer logo and status page artwork across light, eye and dark themes", async ({
  page,
}) => {
  await page.goto("/unauthorized");
  const home = page.locator('header a[href="/"] img:visible');
  await expect(home).toHaveCSS("height", "28px");

  await page.setViewportSize({ width: 320, height: 560 });
  await expect(home).toHaveCSS("height", "24px");

  const footer = page.locator("footer img");
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeInViewport();
  await expect(footer).toHaveAttribute("src", "/brand/main-white.svg");
  await expect(home).toBeInViewport();

  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-rise-logo] img:visible")).toHaveAttribute(
    "src",
    "/brand/wordmark-black.svg",
  );
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 1280, height: 800 });

  // Verify responsive .rise-lockup container query (full-slogan >= 240px, main < 240px) on Student Dashboard
  await page.goto("/login");
  await page.getByLabel(/Email đăng nhập/i).fill("student@ielts.vn");
  await page.locator("#password").fill("Student123!");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/student\/dashboard/);
  const hero = page.locator("main .rise-lockup img:visible").first();
  await expect(hero).toHaveAttribute("src", /\/brand\/full-slogan-(black|white)\.svg$/);
  for (const width of [239, 240]) {
    await page
      .locator("main .rise-lockup")
      .first()
      .evaluate((element, size) => {
        element.style.width = size + "px";
      }, width);
    await expect(hero).toHaveAttribute(
      "src",
      width === 239 ? /\/brand\/main-(black|white)\.svg$/ : /\/brand\/full-slogan-(black|white)\.svg$/,
    );
  }

  for (const [url, theme] of [
    ["/missing-rise-page", "light"],
    ["/maintenance", "eye"],
    ["/maintenance", "dark"],
  ] as const) {
    await page.evaluate((mode) => localStorage.setItem("web_ielts_theme", mode), theme);
    await page.goto(url);
    const color = theme === "dark" ? "white" : "black";
    await expect(page.locator("header img:visible")).toHaveAttribute(
      "src",
      `/brand/wordmark-${color}.svg`,
    );
    await expect(page.locator("main img:visible")).toHaveAttribute("src", `/brand/main-${color}.svg`);
  }
});
