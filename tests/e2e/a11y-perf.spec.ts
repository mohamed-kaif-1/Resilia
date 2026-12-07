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

async function expectZeroAxeViolations(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations,
    `Expected 0 axe violations (all severities) for ${contextLabel}, found: ${JSON.stringify(
      results.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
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

test.describe('RESILIA Accessibility, Responsive Widths (1366/768/640/390/320) & E3 Performance', () => {
  for (const vp of [
    { width: 1366, height: 900, label: 'desktop-1366' },
    { width: 768, height: 1024, label: 'tablet-768' },
    { width: 640, height: 450, label: 'zoom-200pct-640' },
    { width: 320, height: 640, label: 'reflow-320' },
  ]) {
    test(`passes zero axe violations and zero overflow across all 7 pages at ${vp.label}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ALL_ROUTES) {
        await page.goto(`/#/${route}`);
        await expect(page.getByTestId(`page-${route}`)).toBeVisible();
        await expectNoHorizontalOverflow(page, `${vp.label}-${route}`);
        await expectZeroAxeViolations(page, `${vp.label}-${route}`);
      }
    });
  }

  test('traps focus inside mobile navigation drawer, handles Escape focus return, and prevents overflow at 390x844 and 320x640', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/overview');
    await expectNoHorizontalOverflow(page, 'mobile-390-overview');

    const mobileBrandInfo = await page
      .getByTestId('brand-home-link')
      .locator('img')
      .evaluate((el: HTMLImageElement) => ({
        currentSrc: el.currentSrc,
        complete: el.complete,
        naturalWidth: el.naturalWidth,
      }));
    expect(mobileBrandInfo.complete).toBe(true);
    expect(mobileBrandInfo.naturalWidth).toBeGreaterThan(0);
    expect(mobileBrandInfo.currentSrc).toContain('/brand/resilia-mark.png');

    // Verify brand does not overlap header controls or scenario select on narrow mobile
    const headerOverlap = await page.evaluate(() => {
      const brand = document.querySelector('[data-testid="brand-home-link"]');
      const controls = document.querySelector('.top-bar-controls');
      const menuBtnEl = document.querySelector('[data-testid="mobile-menu-button"]');
      if (!brand || !controls || !menuBtnEl) return true;
      const b = brand.getBoundingClientRect();
      const c = controls.getBoundingClientRect();
      const m = menuBtnEl.getBoundingClientRect();
      const intersects = (r1: DOMRect, r2: DOMRect) =>
        !(r1.right <= r2.left || r1.left >= r2.right || r1.bottom <= r2.top || r1.top >= r2.bottom);
      return intersects(b, c) || intersects(b, m);
    });
    expect(headerOverlap, 'Brand link must not overlap menu button or controls').toBe(false);

    const menuBtn = page.getByTestId('mobile-menu-button');
    const drawer = page.getByRole('dialog', { name: 'Site navigation' });
    const closeBtn = page.getByTestId('mobile-drawer-close');

    // Open drawer -> initial focus moves to Close button
    await menuBtn.click();
    await expect(drawer).toBeVisible();
    await expect(closeBtn).toBeFocused();

    // Shift+Tab from Close wraps to last drawer link; Tab wraps back to Close (never escapes behind modal)
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('mobile-nav-comparison')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(closeBtn).toBeFocused();

    // Escape closes drawer and returns focus cleanly to Menu button
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(menuBtn).toBeFocused();

    // Navigate via mobile drawer -> closes drawer and focuses main workspace
    await menuBtn.click();
    await page.getByTestId('mobile-nav-verification').click();
    await expect(page.getByTestId('page-verification')).toBeVisible();
    await expect(drawer).toBeHidden();
    await expect(page.locator('#main-workspace')).toBeFocused();
    await expectNoHorizontalOverflow(page, 'mobile-390-verification');
    await expectZeroAxeViolations(page, 'mobile-390-verification');

    // Compare plans on mobile and verify zero overflow across remaining routes at 320px
    await page.getByTestId('compare-plans-button').click();
    await expect(page.getByTestId('after-confirmed-units')).toContainText('30 units');
    await expectZeroAxeViolations(page, 'mobile-390-verification-post-compare');

    await page.setViewportSize({ width: 320, height: 640 });
    for (const route of ['forecasts', 'inventory', 'transfers', 'procurement', 'comparison'] as const) {
      await menuBtn.click();
      await page.getByTestId(`mobile-nav-${route}`).click();
      await expect(page.getByTestId(`page-${route}`)).toBeVisible();
      await expectNoHorizontalOverflow(page, `mobile-320-${route}`);
    }
  });

  test('supports keyboard-only navigation, live announcements, and visible focus', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/#/overview');

    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    const brandLink = page.getByRole('link', { name: 'RESILIA home' });
    const scenarioSelect = page.getByTestId('scenario-select');
    const resetButton = page.getByTestId('reset-button');

    await page.keyboard.press('Tab');
    await expect(skipLink).toBeFocused();
    await expectVisibleFocusStyle(skipLink, 'skip link');

    await page.keyboard.press('Tab');
    await expect(brandLink).toBeFocused();
    await expectVisibleFocusStyle(brandLink, 'RESILIA home brand link');

    await page.keyboard.press('Tab');
    await expect(scenarioSelect).toBeFocused();
    await expectVisibleFocusStyle(scenarioSelect, 'scenario select');

    await page.keyboard.press('Tab');
    await expect(resetButton).toBeFocused();
    await expectVisibleFocusStyle(resetButton, 'reset button');

    // Navigate away then return home via brand link keyboard Enter
    const verLink = page.getByTestId('nav-verification');
    await verLink.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('page-verification')).toBeVisible();
    await brandLink.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('page-overview')).toBeVisible();

    // Navigate back to Verification via sidebar link keyboard Enter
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
    await expect(page.getByTestId('status-announcement')).toContainText(
      'Recalculated plan with simulated count 50 units at hour 4',
    );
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
