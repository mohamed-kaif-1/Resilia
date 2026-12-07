/// <reference types="node" />
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

interface VercelConfig {
  headers: Array<{
    headers: Array<{
      key: string;
      value: string;
    }>;
  }>;
}

const vercelConfigPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../vercel.json');
const vercelConfig = JSON.parse(readFileSync(vercelConfigPath, 'utf8')) as VercelConfig;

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

// Navigation links switch state immediately without low-contrast mid-fade frames.
// Wait for webfonts and any active CSS animations/transitions to finish before auditing;
// reject explicitly on timeout so a timeout is never treated as settled rendering.
async function waitForSettledRendering(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const nextFrame = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await nextFrame();
    const animations = document.getAnimations();
    if (animations.length > 0) {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.all(animations.map((animation) => animation.finished.catch(() => undefined))),
          new Promise<never>((_, reject) => {
            timerId = setTimeout(
              () => reject(new Error('Timed out waiting for active CSS animations to finish.')),
              2000,
            );
          }),
        ]);
      } finally {
        if (timerId !== undefined) {
          clearTimeout(timerId);
        }
      }
      await nextFrame();
    }
  });
}

async function expectZeroAxeViolations(page: Page, contextLabel: string) {
  await waitForSettledRendering(page);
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
    { width: 640, height: 450, label: 'compact-640' },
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
    const navTransition = await verLink.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return { property: style.transitionProperty, duration: style.transitionDuration };
    });
    expect(navTransition.property === 'none' || navTransition.duration === '0s').toBe(true);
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

  test('updates document.title per route, passes axe on expanded disclosures/popovers/errors, and disambiguates landmarks & buttons', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });

    const expectedTitles: ReadonlyArray<readonly [typeof ALL_ROUTES[number], string]> = [
      ['overview', 'Overview — RESILIA'],
      ['forecasts', 'Stock forecast — RESILIA'],
      ['inventory', 'Medicine inventory — RESILIA'],
      ['verification', 'Stock verification — RESILIA'],
      ['transfers', 'Transfer proposals — RESILIA'],
      ['procurement', 'Procurement planning — RESILIA'],
      ['comparison', 'Policy comparison — RESILIA'],
    ];

    for (const [route, title] of expectedTitles) {
      await page.goto(`/#/${route}`);
      await expect(page.getByTestId(`page-${route}`)).toBeVisible();
      await expect(page).toHaveTitle(title);
    }

    // Open simulation popover (role="note", Escape restores focus to toggle) and verify zero axe violations
    await page.goto('/#/overview');
    const simToggle = page.getByTestId('simulation-info-toggle');
    await simToggle.click();
    const simPanel = page.getByTestId('simulation-info-panel');
    await expect(simPanel).toBeVisible();
    await expect(simPanel).toHaveAttribute('role', 'note');
    await expectZeroAxeViolations(page, 'overview-with-sim-popover');
    await page.keyboard.press('Escape');
    await expect(simPanel).toBeHidden();
    await expect(simToggle).toBeFocused();

    // Forecasts: expand both disclosures + check axe
    await page.goto('/#/forecasts');
    await page.getByTestId('hourly-data-disclosure').locator('summary').click();
    await page.getByTestId('forecast-details-disclosure').locator('summary').click();
    await expectZeroAxeViolations(page, 'forecasts-expanded-disclosures');

    // Inventory: expand batch disclosure + verify unique disambiguated Verify count button names + check axe
    await page.goto('/#/inventory');
    await page.getByTestId('batch-details-disclosure').locator('summary').click();
    const verifyButtons = page.getByTestId('lot-expiry-table').locator('button');
    const verifyCount = await verifyButtons.count();
    expect(verifyCount).toBeGreaterThan(0);
    const verifyNames: string[] = [];
    for (let i = 0; i < verifyCount; i++) {
      const label = await verifyButtons.nth(i).getAttribute('aria-label');
      expect(label).toMatch(/^Verify count for batch .+/);
      verifyNames.push(label!);
    }
    expect(new Set(verifyNames).size).toBe(verifyNames.length);
    await expectZeroAxeViolations(page, 'inventory-expanded-disclosure');

    // Verification: trigger inline validation error + recalculate + expand disclosure + check axe
    await page.goto('/#/verification');
    const countInput = page.getByTestId('physical-count-input');
    await countInput.fill('-1');
    await expect(page.locator('#physical-count-error')).toBeVisible();
    await expectZeroAxeViolations(page, 'verification-validation-error');
    await countInput.fill('80');
    await page.getByTestId('compare-plans-button').click();
    const verDisclosure = page.getByTestId('verification-reasons-disclosure');
    if ((await verDisclosure.count()) > 0) {
      await verDisclosure.locator('summary').click();
    }
    await expectZeroAxeViolations(page, 'verification-post-compare-expanded');

    // Transfers: verify schematic has role="group" + expand rejected alternatives + check axe
    await page.goto('/#/transfers');
    const schematic = page.locator('[aria-label^="Route schematic from "]').first();
    await expect(schematic).toHaveAttribute('role', 'group');
    await page.getByTestId('rejected-alternatives-disclosure').locator('> summary').click();
    await expectZeroAxeViolations(page, 'transfers-expanded-disclosure');

    // Procurement: reset simulation state to restore default shortage gap, verify disambiguated button + expand disclosure + check axe
    await page.getByTestId('reset-button').click();
    await page.goto('/#/procurement');
    const procBtn = page.getByTestId('procurement-to-transfers').first();
    await expect(procBtn).toHaveAttribute('aria-label', /^Review transfers for earlier gap \(.+\)$/);
    await page.getByTestId('order-calculation-disclosure').first().locator('summary').click();
    await expectZeroAxeViolations(page, 'procurement-expanded-disclosure');

    // Policy Comparison: expand full results + open benchmark suite panel + check axe
    await page.goto('/#/comparison');
    await page.getByTestId('policy-full-results-disclosure').locator('summary').click();
    await page.getByTestId('toggle-benchmark-suite').click();
    await expect(page.getByTestId('benchmark-suite-panel')).toBeVisible();
    await expectZeroAxeViolations(page, 'comparison-benchmark-suite-open');
  });

  test('enforces strict vercel.json Content-Security-Policy across all 7 routes without violations or console errors', async ({
    page,
  }) => {
    const headerEntries = vercelConfig.headers[0]?.headers ?? [];
    const cspHeader =
      headerEntries.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    expect(cspHeader).not.toContain("'unsafe-inline'");
    expect(cspHeader).not.toContain('data:');

    const cspViolations: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    await page.addInitScript(() => {
      const win = window as unknown as { __resiliaCspViolations?: string[] };
      win.__resiliaCspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        win.__resiliaCspViolations?.push(
          `${event.violatedDirective}:${event.blockedURI || event.sourceFile || 'inline'}`,
        );
      });
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.route('**/*', async (route) => {
      const response = await route.fetch();
      const headers = {
        ...response.headers(),
        'content-security-policy': cspHeader,
      };
      await route.fulfill({ response, headers });
    });

    for (const route of ALL_ROUTES) {
      await page.goto(`/#/${route}`);
      await expect(page.getByTestId(`page-${route}`)).toBeVisible();
      const found = await page.evaluate(() => {
        const win = window as unknown as { __resiliaCspViolations?: string[] };
        return win.__resiliaCspViolations ?? [];
      });
      cspViolations.push(...found);
    }

    await page.goto('/#/overview');
    await page.getByTestId('simulation-info-toggle').click();
    await expect(page.getByTestId('simulation-info-panel')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.goto('/#/comparison');
    await page.getByTestId('policy-full-results-disclosure').locator('summary').click();
    await page.getByTestId('toggle-benchmark-suite').click();
    await expect(page.getByTestId('benchmark-suite-panel')).toBeVisible();

    const finalViolations = await page.evaluate(() => {
      const win = window as unknown as { __resiliaCspViolations?: string[] };
      return win.__resiliaCspViolations ?? [];
    });
    cspViolations.push(...finalViolations);

    expect(cspViolations, 'Expected zero CSP violations under strict vercel.json CSP').toEqual([]);
    expect(consoleErrors, 'Expected zero console.error under strict CSP').toEqual([]);
    expect(pageErrors, 'Expected zero pageerror under strict CSP').toEqual([]);
  });
});
