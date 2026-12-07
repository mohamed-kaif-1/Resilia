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
| `npm test` | Run all Vitest unit, forecast, invariant, and policy tests |
| `npm run test:coverage` | Run Vitest with V8 coverage + 100% line/branch T1 domain gates |
| `npm run build` | Type check and build the static Vite production bundle (`dist/`) |
| `npm run check:bundle` | Audit initial JS/CSS gzip sizes against the `<= 500 KiB` JS gzip budget |
| `npm run bench` | Run `E1` (30 warmed runs on 20x10x14d) and `E2` (cold run, determinism, bounds) |
| `npm run test:e2e` | Run Playwright E2E, `axe-core` accessibility, keyboard/mobile, and `E3` timing tests |
| `npm run verify` | Run the full verification pipeline end to end |

---

## Canonical Scenario & Judge Journey

The dashboard opens directly onto the seeded **Golden Verify-Before-Transfer** fixture:
- **Recipient Clinic A:** Needs **30 units** to bridge unmet demand starting at **hour 36** (`dispatchCutoffHour = 12`).
- **Hub B (Stale Donor):** Ledger shows 90 units with `verificationRequired: true` (`plausibleLow = 45`, `plausibleHigh = 95`) and a **45-unit** donor reserve floor.
- **Depot C (Confirmed Alternate):** Holds **12 confirmed units** ready to dispatch immediately.

### Three Golden Branches (Before Expedited Procurement)

1. **Pre-Reveal (Initial Load):** Hub B's stale stock is held (`B = 0`), Depot C's confirmed fallback is reserved independently (`C = 12`), leaving a **18-unit** bridge gap.
2. **Case 1 — `confirmed_surplus` (Count = 80 revealed at hour 4 <= 12):** Hub B confirms 80 units, retains 50 (>= 45 floor), supplies **`B = 30`**, **`C = 0`**, **`residual_gap = 0`**.
3. **Case 2 — `limited_surplus` (Count = 50 revealed at hour 4 <= 12):** Hub B confirms only 50 units, retains 45, supplies **`B = 5`**, Depot C supplies **`C = 12`**, leaving **`residual_gap = 13`**.
4. **Case 3 — `confirmation_too_late` (Count = 80 revealed at hour 14 > 12):** Check misses the hour 12 dispatch cutoff (`CHECK_TOO_LATE`), so **`B = 0`**, Depot C supplies **`C = 12`**, leaving **`residual_gap = 18`**.

### Interactive Judge Journey

1. Open the app (`npm run dev` or `npm run preview`) and inspect the **SIMULATED DECISION SUPPORT** banner and **Pre-Reveal (Stale Held)** status.
2. Inspect the **Shortage Forecast & Hourly Timeline** (KPIs, forecast validation status, non-probabilistic empirical scenario range, SVG chart, and scrollable accessible HTML `<table>` equivalent).
3. Examine **Verification Workbench & Cutoff Gate** (decision-swing ranked check queue and confirmed fallback reservation) alongside **FEFO Lot Inventory & Expiry Risks**.
4. Click **Reveal Simulated Count** (or adjust **Simulated Physical Count** and **Confirmation Arrival Hour** directly) to watch transfers, procurement ETA/order quantity, and typed `DecisionReason` evidence recompute live.
5. Switch between the 3 golden presets and the **10-Scenario Paired Benchmark Suite** (comparing `ledger-only`, `always-confirm`, and `targeted-verification` under identical exogenous truth, route outages, and supplier delays), then click **Reset Simulation** to restore the initial golden state.

---

## Architecture & Directory Layout

- `src/domain/` — Pure, deterministic TypeScript simulation engine (zero React, DOM, `window`, `localStorage`, or network calls):
  - `types.ts` — Shared immutable interfaces, bounds (`MAX_FACILITIES = 50`, `MAX_MEDICINES = 30`, `MAX_LOTS = 1000`, `MAX_ROUTES = 500`, `MAX_HORIZON_HOURS = 1440`), and 16 `DecisionReasonCode`s.
  - `validation.ts` — Input validation, ID deduplication, NaN/fraction/negative rejection, and bound enforcement (`BOUND_EXCEEDED`).
  - `forecast.ts` — Leakage-free rolling-origin selection between `trailing-average` and `seasonal-naive` with missing/stockout-censored handling and `q80` empirical residual bands.
  - `inventory.ts` — Hourly FEFO ledger (`simulateObservedLedger`, `simulatePhysicalLedger`) enforcing per-hour expiry -> receipts -> FEFO demand -> strict unit conservation.
  - `projection.ts` — Baseline observed-only projection, bridge window calculation, and FEFO lot risk queue.
  - `eligibility.ts` — Route availability, capacity, storage compatibility, deadline, and post-arrival shelf-life checks.
  - `reserve.ts` — Donor reserve protection (`explicit-floor` and `demand-plus-buffer` FEFO window simulation).
  - `allocation.ts` — Multi-request greedy allocator over shared lot, route, and donor-reserve ledgers.
  - `verification.ts` — Decision-swing ranking across plausible bounds, dispatch-cutoff timeliness gating, and independent confirmed fallback reservation.
  - `procurement.ts` — Expedited order sizing (MOQ / lot-multiple rounding) and ETA vs first-shortage bridge-gap tracking.
  - `policies.ts` — Paired policy evaluator (`ledger-only` vs `always-confirm` vs `targeted-verification`) separating proposed vs realized reserve breaches.
  - `engine.ts` — Dashboard facade (`evaluateDashboardScenario`, `runScenarioSimulation`, `runPairedBenchmarkSuite`).
- `src/fixtures/` — Seeded golden cases (`golden.ts`), 10-scenario paired suite (`scenarios.ts`), and 20-facility / 10-medicine / 14-day benchmark generator (`benchmarkFixture.ts`).
- `src/components/` & `src/styles/app.css` — Accessible, responsive React UI (`HeaderBar`, `ShortageTimeline`, `VerificationWorkbench`, `LotExpiryPanel`, `TransferProcurementPanel`, `PolicyComparisonTable`).
- `scripts/` — `bench-sim.ts` (`E1`/`E2` benchmark) and `check-bundle.ts` (`E3` gzip audit).
- `tests/` — Vitest unit/invariant tests (`tests/unit/`) and Playwright E2E/axe/E3 tests (`tests/e2e/`).

---

## Modeling Assumptions & Limits

- **Deterministic Heuristic:** Allocation prioritizes requests deterministically by `(needByHour asc, unmetUnits desc, requestId asc)` and candidate lots by `(confirmed desc, travelHours asc, expiryHour asc, facilityId/lotId asc, routeId asc)`. It is a fast triage heuristic, not a global mixed-integer optimizer.
- **Empirical Scenario Ranges:** Forecast intervals (`lowUnits`–`highUnits`) represent `q80` empirical selection-window residuals (`bandLabel: 'empirical scenario range'`), **not** calibrated statistical probabilities.
- **Bounded Computation:** Inputs are capped (`<= 50` facilities, `<= 30` medicines, `<= 1000` lots, `<= 500` routes, `<= 1440` horizon hours) and validated up front; invalid or oversized inputs fail explicitly.
- **Client-Side Static Execution:** All simulations run synchronously in memory; reloading resets state.
