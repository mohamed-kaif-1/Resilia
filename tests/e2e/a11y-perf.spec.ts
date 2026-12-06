import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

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

test.describe('RESILIA Accessibility (X1/X2) & Cold-Load Performance (E3)', () => {
  test('passes axe-core checks on desktop (1280x800) pre-reveal, post-reveal, and suite view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    await expectNoSeriousOrCriticalA11yViolations(page, 'desktop pre-reveal');

    await page.getByTestId('reveal-count-button').click();
    await expect(page.getByTestId('reveal-mode-badge')).toHaveText('Post-Reveal (Confirmed)');
    await expectNoSeriousOrCriticalA11yViolations(page, 'desktop post-reveal');

    await page.getByTestId('toggle-benchmark-suite').click();
    await expect(page.getByTestId('benchmark-suite-panel')).toBeVisible();
    await expectNoSeriousOrCriticalA11yViolations(page, 'desktop suite drawer expanded');
  });

  test('passes axe-core and zero horizontal overflow on 360x800 mobile viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');

    await expectNoHorizontalOverflow(page, 'mobile 360px pre-reveal');
    await expectNoSeriousOrCriticalA11yViolations(page, 'mobile 360px pre-reveal');

    await page.getByTestId('reveal-count-button').click();
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('30 units');
    await expectNoHorizontalOverflow(page, 'mobile 360px post-reveal');
    await expectNoSeriousOrCriticalA11yViolations(page, 'mobile 360px post-reveal');

    await page.getByTestId('toggle-benchmark-suite').click();
    await expect(page.getByTestId('benchmark-suite-panel')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'mobile 360px suite expanded');
  });

  test('supports keyboard-only Tab/Enter/Space workflow with accessible names and visible focus', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    const skipLink = page.getByRole('link', { name: 'Skip to main dashboard content' });
    const scenarioSelect = page.getByTestId('scenario-select');
    const resetButton = page.getByTestId('reset-button');
    const physicalCountInput = page.getByTestId('physical-count-input');
    const confirmationHourInput = page.getByTestId('confirmation-hour-input');
    const revealButton = page.getByTestId('reveal-count-button');

    // Tab 1: Skip link becomes focused and visible on screen
    await page.keyboard.press('Tab');
    await expect(skipLink).toBeFocused();
    await expectVisibleFocusStyle(skipLink, 'skip link');
    const skipBox = await skipLink.boundingBox();
    expect(skipBox).not.toBeNull();
    expect(skipBox!.x).toBeGreaterThanOrEqual(0);

    // Tab 2: Scenario Preset select
    await page.keyboard.press('Tab');
    await expect(scenarioSelect).toBeFocused();
    await expectVisibleFocusStyle(scenarioSelect, 'scenario select');
    await expect(scenarioSelect).toHaveAccessibleName('Scenario Preset');

    // Tab 3: Reset Simulation button
    await page.keyboard.press('Tab');
    await expect(resetButton).toBeFocused();
    await expectVisibleFocusStyle(resetButton, 'reset button');
    await expect(resetButton).toHaveAccessibleName('Reset Simulation');

    // Continue Tabbing until Reveal Simulated Count button, verifying inputs along the way
    let reachedPhysical = false;
    let reachedHour = false;
    let reachedReveal = false;

    for (let step = 0; step < 12; step++) {
      await page.keyboard.press('Tab');
      const activeTestId = await page.evaluate(() =>
        document.activeElement?.getAttribute('data-testid'),
      );
      if (activeTestId === 'physical-count-input') {
        reachedPhysical = true;
        await expectVisibleFocusStyle(physicalCountInput, 'physical count input');
        await expect(physicalCountInput).toHaveAccessibleName(/Simulated Physical Count/i);
      } else if (activeTestId === 'confirmation-hour-input') {
        reachedHour = true;
        await expectVisibleFocusStyle(confirmationHourInput, 'confirmation hour input');
        await expect(confirmationHourInput).toHaveAccessibleName('Confirmation Arrival Hour');
      } else if (activeTestId === 'reveal-count-button') {
        reachedReveal = true;
        await expectVisibleFocusStyle(revealButton, 'reveal count button');
        await expect(revealButton).toHaveAccessibleName('Reveal Simulated Count');
        break;
      }
    }

    expect(reachedPhysical, 'Tab order should reach physical-count-input').toBe(true);
    expect(reachedHour, 'Tab order should reach confirmation-hour-input').toBe(true);
    expect(reachedReveal, 'Tab order should reach reveal-count-button').toBe(true);

    // Activate Reveal Simulated Count via keyboard Space
    await page.keyboard.press('Space');
    await expect(page.getByTestId('reveal-mode-badge')).toHaveText('Post-Reveal (Confirmed)');
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('30 units');

    // Shift+Tab back to physical count input and update value via keyboard
    await page.keyboard.press('Shift+Tab');
    await expect(confirmationHourInput).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(physicalCountInput).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('50');
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('5 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('13 units');

    // Focus Reset button via keyboard and press Enter to restore initial state
    await resetButton.focus();
    await expect(resetButton).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('reveal-mode-badge')).toHaveText('Pre-Reveal (Stale Held)');
    await expect(page.getByTestId('donor-b-supplied')).toHaveText('0 units');
    await expect(page.getByTestId('donor-c-supplied')).toHaveText('12 units');
    await expect(page.getByTestId('remaining-bridge-gap')).toHaveText('18 units');
  });

  test('E3 cold-cache local usability timing is <= 2000 ms median across 5 fresh contexts', async ({
    browser,
    baseURL,
  }) => {
    const targetUrl = baseURL ?? 'http://127.0.0.1:4173';
    const samplesMs: number[] = [];

    for (let run = 1; run <= 5; run++) {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        serviceWorkers: 'block',
      });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      try {
        const startTime = performance.now();
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

        const scenarioSelect = page.getByTestId('scenario-select');
        const physicalInput = page.getByTestId('physical-count-input');
        const hourInput = page.getByTestId('confirmation-hour-input');
        const revealBtn = page.getByTestId('reveal-count-button');
        const resetBtn = page.getByTestId('reset-button');

        await Promise.all([
          scenarioSelect.waitFor({ state: 'visible' }),
          physicalInput.waitFor({ state: 'visible' }),
          hourInput.waitFor({ state: 'visible' }),
          revealBtn.waitFor({ state: 'visible' }),
          resetBtn.waitFor({ state: 'visible' }),
        ]);

        await expect(scenarioSelect).toBeEnabled();
        await expect(revealBtn).toBeEnabled();
        await expect(resetBtn).toBeEnabled();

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
