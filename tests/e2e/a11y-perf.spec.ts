import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

const ALL_ROUTES = [
  'overview',
  'forecasts',
  'inventory',
  'verification',
  'transfers',
  'procurement',
  'comparison',
] as const;

async function expectNoSeriousOrCriticalA11yViolations(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    severe,
    `Expected 0 serious/critical axe violations for ${contextLabel}, found: ${JSON.stringify(
      severe.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
    )}`,
  ).toEqual([]);
}

async function expectVisibleFocusStyle(locator: Locator, label: string) {
  const styles = await locator.evaluate((el) => {
    const computed = window.getComputedStyle(el);
    return {
      outlineStyle: computed.outlineStyle,
      outlineWidth: computed.outlineWidth,
      boxShadow: computed.boxShadow,
    };
  });

  const hasOutline = styles.outlineStyle !== 'none' && parseFloat(styles.outlineWidth) >= 1;
  const hasBoxShadow = styles.boxShadow !== 'none' && styles.boxShadow.length > 0;
  expect(
    hasOutline || hasBoxShadow,
    `Expected visible focus indicator on ${label}, got ${JSON.stringify(styles)}`,
  ).toBe(true);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    dims.scrollWidth,
    `Expected zero horizontal overflow (${label}): scrollWidth=${dims.scrollWidth}, innerWidth=${dims.innerWidth}`,
  ).toBeLessThanOrEqual(dims.innerWidth);
}

test.describe('RESILIA Accessibility, Responsive Widths (1366/768/390) & E3 Performance', () => {
  test('passes axe-core and zero overflow across all 7 pages at desktop 1366x900 and tablet 768x1024', async ({
    page,
  }) => {
    for (const vp of [
      { width: 1366, height: 900, label: 'desktop-1366' },
      { width: 768, height: 1024, label: 'tablet-768' },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ALL_ROUTES) {
        await page.goto(`/#/${route}`);
        await expect(page.getByTestId(`page-${route}`)).toBeVisible();
        await expectNoHorizontalOverflow(page, `${vp.label}-${route}`);
        await expectNoSeriousOrCriticalA11yViolations(page, `${vp.label}-${route}`);
      }
    }
  });

  test('supports mobile navigation drawer, axe-core, and zero horizontal overflow at 390x844', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/overview');
    await expectNoHorizontalOverflow(page, 'mobile-390-overview');
    await expectNoSeriousOrCriticalA11yViolations(page, 'mobile-390-overview');

    // Open mobile navigation drawer and switch to Verification
    const menuBtn = page.getByTestId('mobile-menu-button');
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(page.getByRole('dialog', { name: 'Site navigation' })).toBeVisible();
    await page.getByTestId('mobile-nav-verification').click();

    await expect(page.getByTestId('page-verification')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Site navigation' })).toBeHidden();
    await expectNoHorizontalOverflow(page, 'mobile-390-verification');
    await expectNoSeriousOrCriticalA11yViolations(page, 'mobile-390-verification');

    // Compare plans on mobile and check remaining routes for overflow
    await page.getByTestId('compare-plans-button').click();
    await expect(page.getByTestId('after-confirmed-units')).toContainText('30 units');

    for (const route of ['forecasts', 'inventory', 'transfers', 'procurement', 'comparison'] as const) {
      await menuBtn.click();
      await page.getByTestId(`mobile-nav-${route}`).click();
      await expect(page.getByTestId(`page-${route}`)).toBeVisible();
      await expectNoHorizontalOverflow(page, `mobile-390-${route}`);
    }
  });

  test('supports keyboard-only navigation, verification calculation, and visible focus', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/#/overview');

    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    const scenarioSelect = page.getByTestId('scenario-select');
    const resetButton = page.getByTestId('reset-button');

    await page.keyboard.press('Tab');
    await expect(skipLink).toBeFocused();
    await expectVisibleFocusStyle(skipLink, 'skip link');

    // Tab to wordmark, scenario select, reset button
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(scenarioSelect).toBeFocused();
    await expectVisibleFocusStyle(scenarioSelect, 'scenario select');

    await page.keyboard.press('Tab');
    await expect(resetButton).toBeFocused();
    await expectVisibleFocusStyle(resetButton, 'reset button');

    // Navigate to Verification via sidebar link keyboard Enter
    const verLink = page.getByTestId('nav-verification');
    await verLink.focus();
    await expectVisibleFocusStyle(verLink, 'verification sidebar link');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('page-verification')).toBeVisible();

    const countInput = page.getByTestId('physical-count-input');
    const compareBtn = page.getByTestId('compare-plans-button');
    await countInput.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('50');
    await compareBtn.focus();
    await expectVisibleFocusStyle(compareBtn, 'compare plans button');
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('after-confirmed-units')).toContainText('17 units');
    await expect(page.getByTestId('after-unmet-units')).toContainText('13 units');
  });

  test('E3 cold-cache local usability timing is <= 2000 ms median across 5 fresh contexts', async ({
    browser,
    baseURL,
  }) => {
    const targetUrl = baseURL ?? 'http://127.0.0.1:4173';
    const samplesMs: number[] = [];

    for (let run = 1; run <= 5; run++) {
      const context = await browser.newContext({
        viewport: { width: 1366, height: 900 },
        serviceWorkers: 'block',
      });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      try {
        const startTime = performance.now();
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

        await Promise.all([
          page.getByTestId('scenario-select').waitFor({ state: 'visible' }),
          page.getByTestId('reset-button').waitFor({ state: 'visible' }),
          page.getByTestId('overview-primary-action').waitFor({ state: 'visible' }),
        ]);

        const elapsedMs = Number((performance.now() - startTime).toFixed(2));
        samplesMs.push(elapsedMs);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    }

    const sorted = [...samplesMs].sort((a, b) => a - b);
    const medianMs = sorted[Math.floor(sorted.length / 2)] ?? Number.POSITIVE_INFINITY;
    const maxMs = sorted[sorted.length - 1] ?? Number.POSITIVE_INFINITY;

    console.log(
      `[E3] Cold-cache browser usability samples (ms): ${JSON.stringify(samplesMs)} | median=${medianMs} ms | max=${maxMs} ms`,
    );

    expect(samplesMs).toHaveLength(5);
    expect(medianMs).toBeLessThanOrEqual(2000);
  });
});
