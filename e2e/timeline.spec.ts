import { expect, test } from "./fixtures";

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

test("release timeline defaults to the last 3 months and explains missing dates", async ({
  page,
  consoleErrors,
}) => {
  const requests: { start?: string; end?: string }[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/charts/timeline")) requests.push(r.postDataJSON() as { start?: string });
  });
  await page.goto("/#charts");
  const card = page.getByTestId("release-timeline");
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "3 months" })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByLabel("Released until")).toHaveValue(isoDaysAgo(0));
  const from = await card.getByLabel("Released from").inputValue();
  const days = (Date.now() - new Date(`${from}T00:00:00`).getTime()) / 86_400_000;
  expect(days).toBeGreaterThan(88);
  expect(days).toBeLessThan(93);
  // The offline e2e catalog is the legacy import: release years only, no exact dates.
  await expect(card.getByTestId("timeline-empty")).toBeVisible();

  await card.getByRole("button", { name: "12 months" }).click();
  await expect(card.getByRole("button", { name: "12 months" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => requests.at(-1)?.start).toBe(await card.getByLabel("Released from").inputValue());

  // Editing a date switches to a custom range; an inverted range is refused without a request.
  await card.getByLabel("Released from").fill(isoDaysAgo(-5));
  await expect(card.getByRole("alert")).toContainText("start date is after the end date");
  await expect(card.getByRole("button", { name: "12 months" })).toHaveAttribute("aria-pressed", "false");
  expect(consoleErrors).toEqual([]);
});

test("release timeline dots show details on hover and open the game", async ({ page, consoleErrors }) => {
  const start = isoDaysAgo(90);
  const end = isoDaysAgo(0);
  await page.route("**/api/charts/timeline", (route) =>
    route.fulfill({
      json: {
        start,
        end,
        scope_label: "Local catalog (all games)",
        points: [
          { appid: 1794680, name: "Vampire Survivors", release_date: isoDaysAgo(30), price: 4.99, revenue: 2_245_500, reviews: 10_000, score: 97.5, in_studies: false },
          { appid: 1145360, name: "Hades", release_date: isoDaysAgo(60), price: 24.99, revenue: 0, reviews: 0, score: 0, in_studies: false },
        ],
        points_total: 2,
        undated_count: 120,
      },
    }),
  );
  await page.goto("/#charts");
  const card = page.getByTestId("release-timeline");
  await expect(card.getByTestId("timeline-summary")).toContainText("2 games released");
  await expect(card.getByTestId("timeline-summary")).toContainText("1 with $0 est. revenue not plotted");
  await expect(card.getByTestId("timeline-summary")).toContainText("120 games from these years have no exact release date");

  const dot = card.locator(".recharts-scatter-symbol").first();
  await dot.hover({ force: true });
  const tip = card.locator(".chart-tooltip");
  await expect(tip).toContainText("Vampire Survivors");
  await expect(tip).toContainText("10,000");
  await expect(tip).toContainText("$4.99");
  await expect(tip).toContainText("97.5%");

  await card.getByRole("button", { name: "Table" }).click();
  await expect(card.locator("tbody tr")).toHaveCount(2);
  await expect(card.locator("tbody tr").first()).toContainText("Vampire Survivors"); // newest first
  await card.getByRole("button", { name: "Chart" }).click();

  await card.locator(".recharts-scatter-symbol").first().click({ force: true });
  await expect(page).toHaveURL(/#suggest$/);
  await expect(page.locator("#gameTitle")).toHaveText("Vampire Survivors");
  expect(consoleErrors).toEqual([]);
});
