import { expect, test, type Page } from '@playwright/test';

interface ErrorTracker {
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
}

function attachErrorTracker(page: Page): ErrorTracker {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  return { pageErrors, consoleErrors };
}

function expectZeroErrors(tracker: ErrorTracker): void {
  expect(tracker.pageErrors, 'Expected zero uncaught pageerror events').toEqual([]);
  expect(tracker.consoleErrors, 'Expected zero console.error messages').toEqual([]);
}

test.describe('RESILIA 7-Page Workflow & Cross-Page State E2E', () => {
  test('renders warm ivory Overview with active shortage case and links into verification', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await page.goto('/');

    // Header simulation disclosure works cleanly
    const simToggle = page.getByTestId('simulation-info-toggle');
    await expect(simToggle).toHaveText(/Simulation/);
    await simToggle.click();
    await expect(page.getByTestId('simulation-info-panel')).toContainText(
      'Simulated decision support',
    );
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('simulation-info-panel')).toBeHidden();

    // Overview Page 1 lead case metrics (30 needed, 12 confirmed, 18 uncovered)
    await expect(page.getByTestId('page-overview')).toBeVisible();
    await expect(page.getByTestId('overview-headline')).toHaveText('A shortage needs attention');
    await expect(page.getByTestId('overview-case-identity')).toContainText('Clinic A (Recipient)');
    await expect(page.getByTestId('overview-case-identity')).toContainText('Amoxicillin 500mg');
    await expect(page.getByTestId('overview-case-identity')).toContainText('h36');
    await expect(page.getByTestId('overview-required-units')).toHaveText('30');
    await expect(page.getByTestId('overview-confirmed-units')).toHaveText('12');
    await expect(page.getByTestId('overview-unmet-units')).toHaveText('18');
    await expect(page.getByTestId('overview-plan-mode')).toHaveText(
      'Original plan (before verification)',
    );
    await expect(page.getByTestId('overview-next-action-text')).toContainText('Verify');

    // Primary CTA jumps to Verification preserving scenario
    await page.getByTestId('overview-primary-action').click();
    await expect(page.getByTestId('page-verification')).toBeVisible();
    await expect(page.getByTestId('before-confirmed-units')).toHaveText('12 units');
    await expect(page.getByTestId('before-unmet-units')).toHaveText('18 units');
    await expect(page.getByTestId('after-plan-empty')).toBeVisible();

    expectZeroErrors(tracker);
  });

  test('persists recalculated verification state across all 7 pages, handles outdated edits, and resets cleanly', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await page.goto('/#/verification');

    const countInput = page.getByTestId('physical-count-input');
    const hourInput = page.getByTestId('confirmation-hour-input');
    const compareBtn = page.getByTestId('compare-plans-button');

    // 1) Initial 80 at h4 => B=30, C=0, remaining=0
    await compareBtn.click();
    await expect(page.getByTestId('after-plan-badge')).toHaveText('Active plan');
    await expect(page.getByTestId('after-confirmed-units')).toContainText('30 units');
    await expect(page.getByTestId('after-unmet-units')).toContainText('0 units');

    // Before-verification snapshot remains stable at 12 / 18
    await expect(page.getByTestId('before-plan-badge')).toHaveText('Retained for comparison');
    await expect(page.getByTestId('before-confirmed-units')).toHaveText('12 units');
    await expect(page.getByTestId('before-unmet-units')).toHaveText('18 units');

    // 2) Edit input without recalculating => marks after-plan outdated and preserves active 30/0 across pages
    await countInput.fill('50');
    await expect(page.getByTestId('after-plan-badge')).toHaveText('Outdated — recalculate');
    await expect(page.getByTestId('comparison-outdated-notice')).toBeVisible();
    await page.getByTestId('nav-overview').click();
    await expect(page.getByTestId('overview-confirmed-units')).toHaveText('30');
    await expect(page.getByTestId('overview-unmet-units')).toHaveText('0');

    // 3) Return to Verification and recalculate with 50 at h4 => B=5, C=12, remaining=13
    await page.getByTestId('nav-verification').click();
    await hourInput.fill('4');
    await compareBtn.click();
    await expect(page.getByTestId('after-plan-badge')).toHaveText('Active plan');
    await expect(page.getByTestId('after-confirmed-units')).toContainText('17 units');
    await expect(page.getByTestId('after-unmet-units')).toContainText('13 units');

    // Cross-page consistency check across Overview, Transfers, Procurement
    await page.getByTestId('nav-overview').click();
    await expect(page.getByTestId('overview-plan-mode')).toHaveText(
      'Recalculated active plan (after verification)',
    );
    await expect(page.getByTestId('overview-confirmed-units')).toHaveText('17');
    await expect(page.getByTestId('overview-unmet-units')).toHaveText('13');

    await page.getByTestId('nav-transfers').click();
    await expect(page.getByTestId('transfers-plan-mode')).toHaveText(
      'Recalculated active plan (after verification)',
    );
    await expect(page.getByTestId('total-transfers-supplied')).toHaveText('17 units total');
    await expect(page.getByTestId('proposals-table')).toContainText('5');
    await expect(page.getByTestId('proposals-table')).toContainText('12');
    await expect(page.getByTestId('proposals-table')).toContainText('XFER-001');
    await expect(page.getByTestId('proposals-table')).toContainText('XFER-002');
    await expect(page.getByTestId('transfer-details-XFER-001')).toContainText('h 4');
    await expect(page.getByTestId('transfer-details-XFER-001')).toContainText('h 12');
    await expect(page.getByTestId('page-transfers')).toContainText('Hypothetical future plan from h0');
    await expect(page.locator('.sidebar-desktop')).toContainText('Origin h0 · Decision h0');

    await page.getByTestId('nav-procurement').click();
    await expect(page.getByTestId('procurement-bridge-gap')).toHaveText('13 units');

    // 4) Late arrival (h14 > cutoff h12) => B=0, C=12, remaining=18
    await page.getByTestId('nav-verification').click();
    await hourInput.fill('14');
    await expect(page.getByTestId('cutoff-timeliness-badge')).toHaveText(
      'After cutoff (h14 > h12)',
    );
    await compareBtn.click();
    await expect(page.getByTestId('after-confirmed-units')).toContainText('12 units');
    await expect(page.getByTestId('after-unmet-units')).toContainText('18 units');
    await expect(page.getByTestId('after-plan-explanation')).toContainText('after the h12 dispatch cutoff');

    // 5) Browser back/forward & Reset
    await page.goBack();
    await expect(page.getByTestId('page-procurement')).toBeVisible();
    await page.goForward();
    await expect(page.getByTestId('page-verification')).toBeVisible();

    await page.getByTestId('reset-button').click();
    await expect(page.getByTestId('scenario-select')).toHaveValue('confirmed_surplus');
    await expect(page.getByTestId('after-plan-empty')).toBeVisible();
    await expect(countInput).toHaveValue('80');
    await expect(hourInput).toHaveValue('4');

    expectZeroErrors(tracker);
  });

  test('validates verification inputs, handles empty search and no-shortage states, and navigates Inventory to Verification', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await page.goto('/#/verification');

    const countInput = page.getByTestId('physical-count-input');
    const hourInput = page.getByTestId('confirmation-hour-input');
    const compareBtn = page.getByTestId('compare-plans-button');

    // Invalid count (-1) blocks submission with inline error
    await countInput.fill('-1');
    await expect(page.locator('#physical-count-error')).toBeVisible();
    await expect(compareBtn).toBeDisabled();

    await countInput.fill('80');
    await hourInput.fill('999');
    await expect(page.locator('#confirmation-hour-error')).toBeVisible();
    await expect(compareBtn).toBeDisabled();
    await hourInput.fill('4');
    await expect(compareBtn).toBeEnabled();

    // Inventory searchable medicine list + empty search + batch details + link to Verification
    await page.getByTestId('nav-inventory').click();
    await expect(page.getByTestId('page-inventory')).toBeVisible();
    const searchInput = page.getByTestId('medicine-search-input');
    await searchInput.fill('nonexistent-medicine');
    await expect(page.getByTestId('medicine-search-empty')).toBeVisible();
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page.getByTestId('inventory-facility-table')).toContainText('District Hub B');

    await page.getByTestId('batch-details-disclosure').locator('summary').click();
    await expect(page.getByTestId('lot-expiry-table')).toBeVisible();

    // Direct Verify link jumps to Verification, then brand home link returns cleanly
    await page.getByTestId('verify-from-inventory-LOT-B1').click();
    await expect(page.getByTestId('page-verification')).toBeVisible();
    await expect(page.getByTestId('verification-lot-context')).toContainText('LOT-B1');

    await page.getByRole('link', { name: 'RESILIA home' }).click();
    await expect(page.getByTestId('page-overview')).toBeVisible();

    // Verify all brand, favicon, touch-icon, and OG image assets load cleanly with HTTP 200
    for (const assetPath of [
      '/favicon.ico',
      '/favicon-32x32.png',
      '/apple-touch-icon.png',
      '/brand/resilia-logo-horizontal.png',
      '/brand/resilia-mark.png',
      '/brand/resilia-og-preview.png',
    ]) {
      const resp = await page.request.get(assetPath);
      expect(resp.status(), `Expected ${assetPath} to return HTTP 200`).toBe(200);
    }
    const desktopBrandSrc = await page
      .getByTestId('brand-home-link')
      .locator('img')
      .evaluate((el: HTMLImageElement) => ({
        currentSrc: el.currentSrc,
        complete: el.complete,
        naturalWidth: el.naturalWidth,
      }));
    expect(desktopBrandSrc.complete).toBe(true);
    expect(desktopBrandSrc.naturalWidth).toBeGreaterThan(0);
    expect(desktopBrandSrc.currentSrc).toContain('/brand/resilia-logo-horizontal.png');

    await page.getByTestId('nav-verification').click();

    // Accurate fresh stock scenario: Overview shows covered shortage, Procurement shows 0-unit order, Forecasts Hub B shows no shortage
    await page.getByTestId('scenario-select').selectOption('accurate_stock');
    await page.getByTestId('nav-overview').click();
    await expect(page.getByTestId('overview-headline')).toHaveText('Shortage covered by active plan');
    await expect(page.getByTestId('overview-confirmed-units')).toHaveText('30');
    await expect(page.getByTestId('overview-unmet-units')).toHaveText('0');

    await page.getByTestId('nav-forecasts').click();
    await page.getByTestId('forecast-facility-select').selectOption('B');
    await expect(page.getByTestId('forecast-shortage-status')).toHaveText(
      'No shortage within horizon',
    );

    await page.getByTestId('nav-procurement').click();
    await expect(page.getByTestId('recommended-order-units')).toHaveText('0 units');
    await expect(page.getByTestId('procurement-bridge-gap')).toHaveText('0 units');

    // No-feasible-donor scenario: Transfers shows empty state
    await page.getByTestId('scenario-select').selectOption('no_feasible_donor');
    await page.getByTestId('nav-transfers').click();
    await expect(page.getByTestId('proposals-empty-state')).toBeVisible();

    expectZeroErrors(tracker);
  });

  test('renders Forecasts, Transfers, Procurement, and Policy Comparison expandable details and direct routes', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);

    // Direct route loading to Forecasts
    await page.goto('/#/forecasts');
    await expect(page.getByTestId('page-forecasts')).toBeVisible();
    await expect(
      page.getByRole('img', { name: /Stock and demand trajectory/i }),
    ).toBeVisible();
    await expect(page.getByTestId('forecast-empirical-range')).toContainText(
      'non-probabilistic empirical scenario range',
    );

    await page.getByTestId('hourly-data-disclosure').locator('summary').click();
    await expect(page.getByTestId('hourly-timeline-table').locator('tbody tr')).toHaveCount(72);

    await page.getByTestId('forecast-details-disclosure').locator('summary').click();
    await expect(page.getByTestId('forecast-model-name')).toHaveText('trailing-average');

    // Transfers route: first row expanded schematic + toggle collapse/expand + rejected alternatives disclosure
    await page.goto('/#/transfers');
    await expect(page.getByTestId('page-transfers')).toBeVisible();
    await expect(page.getByTestId('transfer-details-XFER-001')).toBeVisible();
    await page.getByTestId('toggle-transfer-XFER-001').click();
    await expect(page.getByTestId('transfer-details-XFER-001')).toBeHidden();
    await page.getByTestId('toggle-transfer-XFER-001').click();
    await expect(page.getByTestId('transfer-details-XFER-001')).toBeVisible();
    await page.getByTestId('rejected-alternatives-disclosure').locator('> summary').click();
    await expect(page.getByTestId('decision-reasons-list')).toContainText('Stock count needs updating');

    // Procurement route: late delivery warning + expandable order calculation + link to Transfers
    await page.goto('/#/procurement');
    await expect(page.getByTestId('page-procurement')).toBeVisible();
    await expect(page.getByTestId('late-procurement-badge')).toHaveText(
      'Arrives after shortage starts',
    );
    await expect(page.getByTestId('late-procurement-warning')).toContainText(
      'never retroactively erases earlier unmet demand',
    );
    await page.getByTestId('order-calculation-disclosure').locator('summary').click();
    await expect(page.getByTestId('recommended-order-units')).toHaveText('0 units');
    await expect(page.getByTestId('procurement-bridge-gap')).toHaveText('18 units');
    await expect(page.getByTestId('procurement-eta-hour')).toHaveText('Arrival: Hour 48');
    await page.getByTestId('procurement-to-transfers').click();
    await expect(page.getByTestId('page-transfers')).toBeVisible();

    // Policy Comparison route: active findings + Trade-off clarity + expandable table + benchmark suite
    await page.goto('/#/comparison');
    await expect(page.getByTestId('page-comparison')).toBeVisible();
    await expect(page.getByTestId('policy-deltas-list')).toContainText('Compared with');

    await page.getByTestId('comparison-scenario-select').selectOption('limited_surplus');
    await expect(page.getByTestId('policy-deltas-list')).toContainText('Trade-off');
    await expect(page.getByTestId('policy-deltas-list')).toContainText('1 fewer donor reserve breach');
    await expect(page.getByTestId('policy-deltas-list')).toContainText('13 more unmet units');
    await expect(page.getByTestId('policy-deltas-list')).toContainText('1 additional stock check');
    await expect(page.getByTestId('policy-deltas-list')).toContainText('Priority ranking');

    await page.getByTestId('policy-full-results-disclosure').locator('summary').click();
    await expect(page.getByTestId('policy-comparison-table').locator('tbody tr')).toHaveCount(3);

    await page.getByTestId('toggle-benchmark-suite').click();
    const suitePanel = page.getByTestId('benchmark-suite-panel');
    await expect(suitePanel).toBeVisible();
    await expect(suitePanel).toContainText('Yes (10/10)');
    await expect(suitePanel.locator('table').nth(1).locator('tbody tr')).toHaveCount(10);

    expectZeroErrors(tracker);
  });
});
