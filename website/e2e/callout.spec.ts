import { expect, test } from "playwright/test";

for (const width of [390, 1280]) {
  test(`installation callout titles fit inside their notes at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/docs/installation", { waitUntil: "domcontentloaded" });

    for (const title of [
      "Do not install renderer packages directly",
      "Theme CSS in global styles",
    ]) {
      const note = page.getByRole("note").filter({ hasText: title });
      const label = note.getByText(title, { exact: true });
      const topInset = await label.evaluate((element) => {
        const note = element.closest('[role="note"]')!;
        return element.getBoundingClientRect().top - note.getBoundingClientRect().top;
      });
      expect(topInset).toBeGreaterThan(0);
    }
  });
}
