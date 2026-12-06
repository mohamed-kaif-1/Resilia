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

test.describe('RESILIA Medicine Redistribution Dashboard E2E', () => {
  test('key-free initial load renders simulation notice and exact pre-reveal golden state', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await page.goto('/');

    // Key-free direct entry with visible simulated decision support notice
    const simBanner = page.getByRole('note', { name: 'Simulation notice' });
    await expect(simBanner).toBeVisible();
    await expect(simBanner).toContainText('SIMULATED DECISION SUPPORT');
    await expect(simBanner).toContainText('Synthetic data only');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'RESILIA — Verify Before Transfer',
    );
    await expect(page.getByTestId('scenario-select')).toHaveValue('confirmed_surplus');
    await expect(page.getByTestId('reveal-mode-badge')).toHaveText('Pre-Reveal (Stale Held)');

    // Pre-reveal golden arithmetic: B=0, C=12, residual_gap=18
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('total-transfers-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('18 units');

    // Shortage projection & forecast KPIs
    await expect(page.getByTestId('first-shortage-hour')).toHaveText('Hour 36');
    await expect(page.getByTestId('bridge-demand-units')).toHaveText('30 units');
    await expect(page.getByTestId('forecast-model-name')).toHaveText('trailing-average');

    // Ranked check due by hour 12 on LOT-B1 with decision swing 30
    const rankedTable = page.getByTestId('ranked-checks-table');
    await expect(rankedTable).toBeVisible();
    const firstCheckRow = rankedTable.locator('tbody tr').first();
    await expect(firstCheckRow).toContainText('#1');
    await expect(firstCheckRow).toContainText('LOT-B1');
    await expect(firstCheckRow).toContainText('30 units');
    await expect(firstCheckRow).toContainText('h 12');
    await expect(firstCheckRow).toContainText('Timely');

    // Confirmed fallback C=12 reserved while B is held
    await expect(page.getByTestId('fallback-reservation-list')).toContainText('LOT-C1');
    await expect(page.getByTestId('fallback-reservation-list')).toContainText('12 units');

    expectZeroErrors(tracker);
  });

  test('executes all 3 golden branches via scenario preset selection and Reveal Simulated Count', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await page.goto('/');

    // 1) confirmed_surplus: B=30, C=0, residual_gap=0
    await page.getByTestId('reveal-count-button').click();
    await expect(page.getByTestId('reveal-mode-badge')).toHaveText('Post-Reveal (Confirmed)');
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('30 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('0 units');
    await expect(page.getByTestId('reveal-outcomes-list')).toContainText(
      'Timely (30 units allocated)',
    );

    // 2) limited_surplus: switches back to pre-reveal, then reveals B=5, C=12, residual_gap=13
    await page.getByTestId('scenario-select').selectOption('limited_surplus');
    await expect(page.getByTestId('reveal-mode-badge')).toHaveText('Pre-Reveal (Stale Held)');
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('18 units');

    await page.getByTestId('reveal-count-button').click();
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('5 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('13 units');
    await expect(page.getByTestId('reveal-outcomes-list')).toContainText(
      'Timely (5 units allocated)',
    );

    // 3) confirmation_too_late: switches to pre-reveal, then reveals B=0, C=12, residual_gap=18 with CHECK_TOO_LATE
    await page.getByTestId('scenario-select').selectOption('confirmation_too_late');
    await expect(page.getByTestId('cutoff-timeliness-badge')).toHaveText(
      'Misses Cutoff (h 14 > h 12)',
    );
    await page.getByTestId('reveal-count-button').click();
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('18 units');
    await expect(page.getByTestId('reveal-outcomes-list')).toContainText(
      'CHECK_TOO_LATE (0 units allocated)',
    );
    await expect(page.getByTestId('decision-reasons-list')).toContainText('CHECK_TOO_LATE');

    expectZeroErrors(tracker);
  });

  test('recomputes golden outcomes interactively from physical count & confirmation hour inputs and resets cleanly', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await page.goto('/');

    const countInput = page.getByTestId('physical-count-input');
    const hourInput = page.getByTestId('confirmation-hour-input');
    const revealButton = page.getByTestId('reveal-count-button');

    // Interactive limited_surplus via inputs (50 units at hour 4 <= cutoff 12)
    await countInput.fill('50');
    await hourInput.fill('4');
    await revealButton.click();
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('5 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('13 units');

    // Interactive confirmed_surplus via inputs (80 units at hour 12 = exact cutoff boundary)
    await countInput.fill('80');
    await hourInput.fill('12');
    await expect(page.getByTestId('cutoff-timeliness-badge')).toHaveText('Timely (h 12 ≤ h 12)');
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('30 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('0 units');

    // Interactive confirmation_too_late via inputs (hour 14 > cutoff 12)
    await hourInput.fill('14');
    await expect(page.getByTestId('cutoff-timeliness-badge')).toHaveText(
      'Misses Cutoff (h 14 > h 12)',
    );
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('18 units');
    await expect(page.getByTestId('decision-reasons-list')).toContainText('CHECK_TOO_LATE');

    // Switch scenario and then click Reset Simulation to verify clean pre-reveal restoration
    await page.getByTestId('scenario-select').selectOption('limited_surplus');
    await page.getByTestId('reset-button').click();

    await expect(page.getByTestId('scenario-select')).toHaveValue('confirmed_surplus');
    await expect(page.getByTestId('reveal-mode-badge')).toHaveText('Pre-Reveal (Stale Held)');
    await expect(countInput).toHaveValue('80');
    await expect(hourInput).toHaveValue('4');
    await expect(page.getByTestId('cutoff-timeliness-badge')).toHaveText('Timely (h 4 ≤ h 12)');
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('18 units');

    expectZeroErrors(tracker);
  });

  test('displays FEFO lot queue, chart HTML table equivalent, no-stockout text, procurement ETA, and 3-policy suite', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await page.goto('/');

    // 1) Shortage timeline SVG + accessible HTML <table> equivalent
    await expect(
      page.getByRole('img', { name: /Hourly inventory and demand chart/i }),
    ).toBeVisible();
    const timelineTable = page.getByTestId('hourly-timeline-table');
    await expect(timelineTable).toBeVisible();
    await expect(timelineTable.locator('tbody tr')).toHaveCount(72);

    // 2) FEFO lot expiry panel on golden scenario
    const lotTable = page.getByTestId('lot-expiry-table');
    await expect(lotTable).toBeVisible();
    await expect(lotTable.locator('tbody tr')).toHaveCount(3);
    await expect(page.getByTestId('stale-lots-count')).toHaveText('1');
    await expect(lotTable).toContainText('LOT-B1');
    await expect(lotTable).toContainText('Stale Count');
    await expect(lotTable).toContainText('24 h');

    // 3) Procurement ETA + LATE_PROCUREMENT on golden scenario
    await expect(page.getByTestId('procurement-eta-hour')).toHaveText('Hour 48');
    await expect(page.getByTestId('late-procurement-badge')).toHaveText('LATE_PROCUREMENT');
    await expect(page.getByTestId('late-procurement-warning')).toContainText(
      'never retroactively erase earlier unmet demand',
    );
    await expect(page.getByTestId('procurement-bridge-gap')).toHaveText('18 units');

    // 4) 3-policy comparison table + paired 10-scenario suite drawer
    const policyTable = page.getByTestId('policy-comparison-table');
    await expect(policyTable.locator('tbody tr')).toHaveCount(3);
    await expect(page.getByTestId('policy-row-ledger-only')).toContainText('Ledger-Only');
    await expect(page.getByTestId('policy-row-always-confirm')).toContainText('Always-Confirm');
    await expect(page.getByTestId('policy-row-targeted-verification')).toContainText(
      'Targeted Verification',
    );
    await expect(page.getByTestId('policy-deltas-list')).toContainText('GAIN');

    const toggleSuiteBtn = page.getByTestId('toggle-benchmark-suite');
    await expect(toggleSuiteBtn).toHaveAttribute('aria-expanded', 'false');
    await toggleSuiteBtn.click();
    await expect(toggleSuiteBtn).toHaveAttribute('aria-expanded', 'true');

    const suitePanel = page.getByTestId('benchmark-suite-panel');
    await expect(suitePanel).toBeVisible();
    await expect(suitePanel).toContainText('Yes (10/10)');
    await expect(suitePanel.locator('table').nth(1).locator('tbody tr')).toHaveCount(10);

    // 5) Check explicit "No stockout within horizon" on accurate_stock (Hub B series)
    await page.getByTestId('scenario-select').selectOption('accurate_stock');
    await expect(page.getByTestId('stale-lots-count')).toHaveText('0');
    await expect(page.getByTestId('ranked-checks-empty')).toBeVisible();
    await page.locator('#pair-select').selectOption('B::X');
    await expect(page.getByTestId('first-shortage-hour')).toHaveText('No stockout within horizon');

    // 6) Check FEFO earliest-expiry order & EXPIRY_AT_ARRIVAL on expiry_loss
    await page.getByTestId('scenario-select').selectOption('expiry_loss');
    const expiryRows = page.getByTestId('lot-expiry-table').locator('tbody tr');
    await expect(expiryRows.nth(0)).toContainText('LOT-B-EXP');
    await expect(expiryRows.nth(0)).toContainText('h 8');
    await expect(expiryRows.nth(1)).toContainText('LOT-B-GOOD');
    await expect(expiryRows.nth(1)).toContainText('h 200');
    await expect(page.getByTestId('facility-expiry-waste')).toHaveText('12 units');
    await expect(page.getByTestId('decision-reasons-list')).toContainText('EXPIRY_AT_ARRIVAL');

    expectZeroErrors(tracker);
  });
});
