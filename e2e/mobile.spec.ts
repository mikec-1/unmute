import { expect, test, type Locator, type Page } from "@playwright/test";

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
}

async function expectFits(page: Page) {
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
}

async function expectOnScreen(locator: Locator, minSize = 32) {
  const box = await locator.boundingBox();
  expect(box, "control should be laid out").not.toBeNull();
  const viewport = locator.page().viewportSize();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1);
  expect(box!.width).toBeGreaterThanOrEqual(minSize);
  expect(box!.height).toBeGreaterThanOrEqual(minSize);
}

async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Live Call" })).toBeVisible({
    timeout: 15_000,
  });
}

test.describe("mobile layout", () => {
  test("home screen fits and the call controls stay on screen", async ({
    page,
  }) => {
    await openHome(page);
    await expectFits(page);

    const header = page.getByRole("banner");
    const live = page.getByRole("tab", { name: "Live Call" });
    const demo = page.getByRole("tab", { name: "Demo Call" });
    const vision = page.getByRole("tab", { name: "Vision" });
    const start = header.getByRole("button", { name: "Start Live Call" });

    for (const control of [live, demo, vision, start]) {
      await expectOnScreen(control);
    }

    const panelStart = page
      .getByRole("main")
      .getByRole("button", { name: "Start Live Call" });
    await panelStart.scrollIntoViewIfNeeded();
    await expectOnScreen(panelStart);
    await expectFits(page);

    // The message box on the home screen (the camera's own box appears once the camera is on).
    const message = page.getByRole("textbox", { name: "Type a message" });
    await message.scrollIntoViewIfNeeded();
    await expectOnScreen(message, 44);
    await expectOnScreen(page.getByRole("button", { name: "Send message" }), 44);
    // Text inputs under 16px make iPhones zoom the whole page when tapped.
    for (const input of await page.locator("input[type=text], textarea").all()) {
      if (!(await input.isVisible())) continue;
      const size = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(size, "phone text inputs need 16px text so iOS doesn't zoom").toBeGreaterThanOrEqual(16);
    }

    await demo.click();
    const demoStart = header.getByRole("button", { name: "Demo a Call" });
    await expect(demoStart).toBeVisible();
    await expectOnScreen(demoStart);
    await expect(demo).toHaveAttribute("aria-selected", "true");

    await vision.click();
    const visionStart = header.getByRole("button", { name: "Start Vision" });
    await expect(visionStart).toBeVisible();
    await expectOnScreen(visionStart);
    await expectFits(page);
  });

  test("a demo call can start without the screen growing sideways", async ({
    page,
  }) => {
    await openHome(page);
    const header = page.getByRole("banner");
    await page.getByRole("tab", { name: "Demo Call" }).click();
    await header.getByRole("button", { name: "Demo a Call" }).click();
    const end = header.getByRole("button", { name: "End Call" });
    await expect(end).toBeVisible({ timeout: 15_000 });
    await expectOnScreen(end);
    await expectFits(page);
  });

  test("the receptionist phone fits a narrow screen", async ({ page }) => {
    await page.goto("/phone/room-mobile?caller=Ella&target=Dr%20Huber");
    await expect(
      page.getByRole("heading", { name: "Incoming Call — Unmute for Ella" })
    ).toBeVisible();
    const answer = page.getByRole("button", { name: "Answer" });
    await expectOnScreen(answer);
    expect((await answer.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByText("Dr Huber")).toBeVisible();
    await expectFits(page);
  });
});
