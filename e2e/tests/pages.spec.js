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
  ['/me', null],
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
      const { overflow, culprits } = await page.evaluate(() => {
        // RTL: scrollLeft 0 shows the right-hand (start) edge, so anything overflowing ends up at left < 0
        window.scrollTo(0, window.scrollY);
        const vw = document.documentElement.clientWidth;
        const describe = (el) => {
          const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 6).join('.') : '';
          return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} [${(el.textContent || '').trim().slice(0, 30)}]`;
        };
        // innermost elements that stick out of the viewport on either side (RTL overflows to the left)
        const out = [...document.querySelectorAll('body *')].filter((el) => {
          const r = el.getBoundingClientRect();
          if (!r.width || (r.left >= -1 && r.right <= vw + 1)) return false;
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const o = getComputedStyle(p).overflowX;
            if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return false;
          }
          return ![...el.children].some((c) => { const cr = c.getBoundingClientRect(); return cr.width && (cr.left < -1 || cr.right > vw + 1); });
        });
        // containers whose content is wider than themselves and that let it spill (overflow: visible), deepest first
        const spill = [...document.querySelectorAll('body *')].filter((el) =>
          el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).overflowX === 'visible').reverse();
        const box = (el) => { const r = el.getBoundingClientRect(); return `${describe(el)} left=${Math.round(r.left)} right=${Math.round(r.right)} w=${Math.round(r.width)}`; };
        const main = document.getElementById('main');
        return {
          overflow: document.documentElement.scrollWidth - vw,
          culprits: [
            `viewport=${vw} body=${document.body.scrollWidth} main=${main ? box(main) : '-'}`,
            ...spill.slice(0, 6).map((el) => `spills: ${box(el)} content=${el.scrollWidth}`),
            ...out.slice(0, 3).map((el) => `outside: ${box(el)}`),
          ],
        };
      });
      expect(overflow, `${path} scrolls sideways by ${overflow}px. Sticking out:\n${culprits.join('\n')}`).toBeLessThanOrEqual(1);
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
