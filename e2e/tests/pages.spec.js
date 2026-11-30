// Logs in as the demo supervisor, opens every operational page and checks that it renders:
// a page title, no "page not found", no uncaught script error, and no sideways scroll.
// A full-page screenshot of each page is attached to the report for review.
import { test, expect } from '@playwright/test';

const PASSWORD = process.env.DEMO_PASSWORD;
const PAGES = [
  ['/', 'لوحة المؤشرات'],
  ['/rotation', 'المناوبات والطلبات'],
  ['/shifts', null],
  ['/tasks', null],
  ['/handover', 'تسليم واستلام الورديات'],
  ['/leaves', null],
  ['/skills', null],
  ['/development', null],
  ['/notifications', null],
];

async function login(page, email) {
  await page.goto('/');
  await page.getByLabel('البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور').fill(PASSWORD);
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'لوحة المؤشرات' })).toBeVisible();
}

test.beforeAll(() => {
  if (!PASSWORD) throw new Error('DEMO_PASSWORD is required');
});

test('supervisor can open every operational page', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, 'supervisor@demo.local');

  for (const [path, title] of PAGES) {
    await test.step(path, async () => {
      await page.goto(path);
      const h1 = page.getByRole('heading', { level: 1 });
      await expect(h1.first()).toBeVisible();
      if (title) await expect(h1.first()).toHaveText(title);
      await expect(page.getByText('الصفحة غير موجودة')).toHaveCount(0);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
      await info.attach(`${info.project.name}${path === '/' ? '/dashboard' : path}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
    });
  }
  expect(errors, 'uncaught script errors').toEqual([]);
});

test('rotation schedule days can be chosen with the keyboard', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard path is checked on desktop');
  await login(page, 'supervisor@demo.local');
  await page.goto('/rotation');
  const dayButtons = page.locator('thead th button[aria-pressed]');
  await expect(dayButtons.first()).toBeVisible();
  expect(await dayButtons.count()).toBe(28);
  await expect(dayButtons.first()).toHaveAttribute('aria-pressed', 'true');

  const second = dayButtons.nth(1);
  await second.focus();
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(dayButtons.first()).toHaveAttribute('aria-pressed', 'false');
});
