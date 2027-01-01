import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.use({
  deviceScaleFactor: 2,
  launchOptions: { executablePath: process.env.DOCK_CHROME },
});
const live = process.env.DOCK_URL;
test.beforeEach(async ({ page }) => {
  test.setTimeout(180000);
  if (!live)
    await page.route("**/api/intake", async (route) => {
      const response = await route.fetch({
        url: "http://127.0.0.1:8092/api/intake",
      });
      await route.fulfill({ response });
    });
  await page.goto(live || process.env.LOCAL_DESK || "http://127.0.0.1:3100");
  await expect(
    page.getByRole("button", { name: /Pier Nine/ }).first(),
  ).toBeVisible({ timeout: 30000 });
});
async function inspect(page: Page, screen: string, width: number) {
  await page.evaluate(() => document.fonts.ready);
  const report = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll("body *")).filter(
      (n): n is HTMLElement => n instanceof HTMLElement && !!n.offsetWidth,
    );
    return {
      width: document.documentElement.scrollWidth,
      fonts: [
        ...new Set(
          nodes
            .filter((n) =>
              [...n.childNodes].some(
                (c) => c.nodeType === 3 && c.textContent?.trim(),
              ),
            )
            .map((n) => getComputedStyle(n).fontSize),
        ),
      ],
      clipped: nodes
        .filter(
          (n) =>
            n.scrollWidth > n.clientWidth + 2 &&
            !n.matches("select,input,.excerpt"),
        )
        .map((n) => n.tagName + "." + n.className),
    };
  });
  await page.screenshot({
    path: "screenshots/" + screen + "-" + width + ".png",
    fullPage: true,
    scale: "css",
    animations: "disabled",
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  console.log(
    screen,
    width,
    report,
    violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]),
  );
  expect.soft(report.width).toBe(width);
  expect.soft(report.clipped).toEqual([]);
  expect.soft(report.fonts.sort()).toEqual(["13px", "16px", "20px", "48px"]);
  expect.soft(violations.map((v) => v.id)).toEqual([]);
}
for (const width of [1440, 390]) {
  test("Review desk at " + width, async ({ page }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width, height: width > 400 ? 960 : 844 });
    await inspect(page, "inbox", width);
    await page
      .getByRole("button", { name: /Pier Nine/ })
      .first()
      .click();
    await expect(page.getByText("Parsed order")).toBeVisible();
    await inspect(page, "order", width);
    await page.getByRole("button", { name: "History" }).click();
    await expect(page.getByText("Approved orders")).toBeVisible();
    await inspect(page, "history", width);
  });
}
test("Arrow navigation, edits, guarded Enter and a single receipt", async ({
  page,
}) => {
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("button", { name: /Pier Nine/ }).first(),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Original message")).toBeVisible();
  const approve = page.getByRole("button", { name: "Approve order" });
  await expect(approve).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(approve).toBeDisabled();
  await page.getByLabel("Product 1").selectOption("DL004");
  await expect(approve).toBeEnabled();
  const field = page.getByLabel("Quantity 1");
  await field.fill("7");
  await field.press("Enter");
  await expect(field).toHaveValue("7");
  await page.getByRole("button", { name: "Next order" }).click();
  await expect(approve).toBeDisabled();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("article")).toBeFocused();
  await expect(field).toHaveValue("7");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Orders needing review")).toBeVisible();
  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByText("PO-pier-101")).toHaveCount(1);
});
