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

  // The mouse back button (button 3) returns to the chart, but only after a chart click.
  await page.evaluate(() => window.dispatchEvent(new MouseEvent("mouseup", { button: 3, cancelable: true })));
  await expect(page).toHaveURL(/#charts$/);
  await expect(card).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test("release timeline table names open the game; Back returns to the chart", async ({ page }) => {
  await page.route("**/api/charts/timeline", (route) =>
    route.fulfill({
      json: {
        start: isoDaysAgo(90),
        end: isoDaysAgo(0),
        scope_label: "Local catalog (all games)",
        points: [
          { appid: 1794680, name: "Vampire Survivors", release_date: isoDaysAgo(30), price: 4.99, revenue: 2_245_500, reviews: 10_000, score: 97.5, in_studies: false },
        ],
        points_total: 1,
        undated_count: 0,
      },
    }),
  );
  await page.goto("/#charts");
  const card = page.getByTestId("release-timeline");
  await card.getByRole("button", { name: "Table" }).click();
  await card.getByRole("button", { name: "Vampire Survivors" }).click();
  await expect(page).toHaveURL(/#suggest$/);
  await expect(page.locator("#gameTitle")).toHaveText("Vampire Survivors");
  await page.goBack();
  await expect(page).toHaveURL(/#charts$/);
  await expect(card.getByRole("button", { name: "Vampire Survivors" })).toBeVisible(); // still the table

  // A tab click does not add history: mouse back on Suggest then does nothing special.
  await page.locator("#tab-suggest").click();
  await page.evaluate(() => window.dispatchEvent(new MouseEvent("mouseup", { button: 3, cancelable: true })));
  await expect(page).toHaveURL(/#suggest$/);
});

test("release timeline zooms into a dragged box, highlights the hovered dot", async ({ page, consoleErrors }) => {
  const point = (appid: number, name: string, days: number, revenue: number) => ({
    appid, name, release_date: isoDaysAgo(days), price: 9.99, revenue, reviews: 500, score: 90, in_studies: false,
  });
  await page.route("**/api/charts/timeline", (route) =>
    route.fulfill({
      json: {
        start: isoDaysAgo(90),
        end: isoDaysAgo(0),
        scope_label: "Local catalog (all games)",
        points: [point(1, "Early Hit", 80, 5_000_000), point(2, "Late Small", 10, 2_000), point(3, "Late Mid", 12, 40_000)],
        points_total: 3,
        undated_count: 0,
      },
    }),
  );
  await page.goto("/#charts");
  const card = page.getByTestId("release-timeline");
  const dots = card.locator(".recharts-scatter-symbol");
  await expect(dots).toHaveCount(3);

  const first = dots.first();
  await first.hover({ force: true });
  await expect(first.locator(".chart-dot-core")).toHaveCSS("r", "7px");

  // Drag a box around the two late, small games (right half, lower part of the plot).
  const plot = await card.locator(".recharts-cartesian-grid").boundingBox();
  if (!plot) throw new Error("no plot area");
  await page.mouse.move(plot.x + plot.width * 0.6, plot.y + plot.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(plot.x + plot.width * 0.99, plot.y + plot.height * 0.99, { steps: 5 });
  await page.mouse.up();
  await expect(card.getByTestId("timeline-summary")).toContainText("zoomed in: 2 in view");
  await expect(dots).toHaveCount(2);

  await card.getByRole("button", { name: "Reset zoom" }).click();
  await expect(dots).toHaveCount(3);
  await expect(card.getByRole("button", { name: "Reset zoom" })).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});
