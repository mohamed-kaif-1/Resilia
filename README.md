# RESILIA — Verify Before Transfer

> **Simulated Decision Support Notice:** RESILIA runs strictly in-browser on synthetic supply-chain fixtures. It requires **no API keys, no external AI services, no backend database, and no real patient or warehouse data**. All transfer and procurement outputs are inert, human-reviewed recommendations.

RESILIA is a medicine redistribution and inventory-verification simulator for multi-facility pharmacy coordinators. Its central question is whether spending time to confirm one stale donor stock count before dispatch closes will materially change an urgent transfer plan—or whether the coordinator should dispatch a confirmed alternate fallback immediately without waiting.

---

## Quickstart (Key-Free Local Setup)

**Prerequisites:** Node.js `>= 22` (tested on `v25.8.2`) and `npm` (`11.11.1`).

```bash
# 1. Install exact lockfile dependencies
npm ci

# 2. Start the interactive development dashboard
npm run dev

# 3. Or build and preview the production bundle locally (http://localhost:4173, or pass -- --host 127.0.0.1)
npm run build
npm run preview
```

### Verification & Benchmark Commands

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Strict TypeScript type checking (`tsconfig.json` and `tsconfig.node.json`) |
| `npm run lint` | ESLint check across all TypeScript/TSX sources and scripts |
| `npm test` | Run all Vitest unit, forecast, invariant, policy, and UI state tests |
| `npm run test:coverage` | Run Vitest with V8 coverage + 100% line/branch T1 domain gates |
| `npm run build` | Type check and build the static Vite production bundle (`dist/`) |
| `npm run check:bundle` | Audit initial JS/CSS gzip sizes against the `<= 500 KiB` JS gzip budget |
| `npm run bench` | Run `E1` (30 warmed runs on 20x10x14d) and `E2` (cold run, determinism, bounds) |
| `npm run test:e2e` | Run Playwright E2E, `axe-core` accessibility, keyboard/mobile (`1366`/`768`/`390`), and `E3` timing tests |
| `npm run verify` | Run the full verification pipeline end to end |

---

## Seven Focused Pages & Shared Simulation State

The interface uses a persistent left sidebar on desktop (accessible drawer on mobile `< 960px`), a shared scenario and reset header with a `Simulation` notice disclosure, and hash-based routes (`#/overview`, `#/forecasts`, `#/inventory`, `#/verification`, `#/transfers`, `#/procurement`, `#/comparison`) that preserve active simulation state across navigation and support browser back/forward and direct URL loading:

1. **Overview (`#/overview`):** Case-first summary showing the active shortage facility and medicine, projected shortage time, required/confirmed/uncovered quantities, a single engine-derived next action, and facility sources.
2. **Forecasts (`#/forecasts`):** Chart-first stock and demand trajectory with units, time origin, shortage callout, non-probabilistic empirical scenario range, and expandable `Hourly data` and `Forecast details` sections.
3. **Inventory (`#/inventory`):** Searchable medicine list alongside cross-facility availability separating recorded, committed, confirmed transferable, and verification-needed quantities, visible expiry/count-freshness alerts, expandable `Batch and expiry details`, and direct links into Verification.
4. **Verification (`#/verification`):** Before-and-after comparison keeping the pre-verification baseline snapshot stable beside the recalculated plan, validated count and confirmation-hour inputs relative to dispatch cutoff, and outdated-result flagging when inputs are edited.
5. **Transfers (`#/transfers`):** Compact proposal list with expandable source-to-destination route schematics, timing, batch/expiry details, constraints, and secondary `Rejected alternatives`.
6. **Procurement (`#/procurement`):** Timing-first comparison between shortage onset and replenishment arrival, highlighting any uncovered gap before delivery, computed recommended order, expandable `Order calculation`, and direct link to Transfers.
7. **Policy Comparison (`#/comparison`):** Plain-language findings comparing targeted verification against checking every donor (`always-confirm`) and using recorded stock only (`ledger-only`)—including ties and cutoff losses—plus expandable `Full results and metric definitions` and the 10-scenario benchmark suite.

---

## Canonical Scenario & Judge Journey

The dashboard opens directly onto the seeded **Golden Verify-Before-Transfer** fixture:
- **Recipient Clinic A:** Needs **30 units** to bridge unmet demand starting at **hour 36** (`dispatchCutoffHour = 12`).
- **District Hub B (Primary):** Ledger shows 90 units with `verificationRequired: true` (`plausibleLow = 45`, `plausibleHigh = 95`) and a **45-unit** donor reserve floor.
- **Reserve Depot C (Fallback):** Holds **12 confirmed units** ready to dispatch immediately.

### Three Golden Branches (Before Expedited Procurement)

1. **Pre-Verification (Initial Load):** Hub B's unverified stock is held (`B = 0`), Depot C's confirmed fallback is reserved independently (`C = 12`), leaving **18 units** uncovered.
2. **Case 1 — `confirmed_surplus` (Count = 80 revealed at hour 4 <= 12):** Hub B confirms 80 units, retains 50 (>= 45 floor), supplies **`B = 30`**, **`C = 0`**, **`remaining_unmet = 0`**.
3. **Case 2 — `limited_surplus` (Count = 50 revealed at hour 4 <= 12):** Hub B confirms only 50 units, retains 45, supplies **`B = 5`**, Depot C supplies **`C = 12`**, leaving **`remaining_unmet = 13`**.
4. **Case 3 — `confirmation_too_late` (Count = 80 revealed at hour 14 > 12):** Check misses the hour 12 dispatch cutoff (`CHECK_TOO_LATE`), so **`B = 0`**, Depot C supplies **`C = 12`**, leaving **`remaining_unmet = 18`**.

---

## Architecture & Directory Layout

- `src/domain/` — Pure, deterministic TypeScript simulation engine (zero React, DOM, `window`, `localStorage`, or network calls):
  - `types.ts`, `validation.ts`, `forecast.ts`, `inventory.ts`, `projection.ts`, `eligibility.ts`, `reserve.ts`, `allocation.ts`, `verification.ts`, `procurement.ts`, `policies.ts`, `engine.ts`, `reasons.ts`.
- `src/state/` — Hash router (`router.ts`) and shared simulation context (`SimulationContext.tsx`, `simulationStore.ts`).
- `src/components/shell/` — Responsive Warm Ivory `AppShell` (header, persistent sidebar, mobile navigation drawer, simulation notice popover).
- `src/pages/` — Seven focused pages (`OverviewPage.tsx`, `ForecastsPage.tsx`, `InventoryPage.tsx`, `VerificationPage.tsx`, `TransfersPage.tsx`, `ProcurementPage.tsx`, `PolicyComparisonPage.tsx`).
- `src/fixtures/` — Seeded golden cases (`golden.ts`), 10-scenario paired suite (`scenarios.ts`), and 20-facility / 10-medicine / 14-day benchmark generator (`benchmarkFixture.ts`).
- `scripts/` — `bench-sim.ts` (`E1`/`E2` benchmark) and `check-bundle.ts` (`E3` gzip audit).
- `tests/` — Vitest unit/invariant/UI-state tests (`tests/unit/`) and Playwright E2E/axe/E3 tests (`tests/e2e/`).

---

## Modeling Assumptions & Limits

- **Deterministic Heuristic:** Allocation prioritizes requests deterministically by `(needByHour asc, unmetUnits desc, requestId asc)` and candidate lots by `(confirmed desc, travelHours asc, expiryHour asc, facilityId/lotId asc, routeId asc)`.
- **Empirical Scenario Ranges:** Forecast intervals (`lowUnits`–`highUnits`) represent `q80` empirical selection-window residuals (`bandLabel: 'empirical scenario range'`), **not** calibrated statistical probabilities.
- **Bounded Computation:** Inputs are capped (`<= 50` facilities, `<= 30` medicines, `<= 1000` lots, `<= 500` routes, `<= 1440` horizon hours) and validated up front; invalid or oversized inputs fail explicitly.
- **Client-Side Static Execution:** All simulations run synchronously in memory; reloading resets state.
