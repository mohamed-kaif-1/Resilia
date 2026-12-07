<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/resilia-logo-card.png" />
  <img src="public/brand/resilia-logo-horizontal.png" alt="RESILIA" width="210" height="48" />
</picture>

# RESILIA

> “Verify stock before planning a transfer.”

A nearby facility may list medicine surplus on paper, yet an outdated stock count can make a transfer recommendation unsafe—either depleting the donor’s own safety reserve or wasting dispatch hours on phantom inventory. **RESILIA** models multi-facility shortage triage in the browser and explores which physical stock checks can change a transfer decision before dispatch closes.

- **Repository:** https://github.com/mohamed-kaif-1/Resilia
- **Live app:** https://resilia-health.vercel.app/
- **Project context:** Synthetic-data decision-support prototype built for **PromptWars × Technical Community University on Hack2skill**. It uses **zero API keys, zero external AI services, and zero live clinical, warehouse, or purchasing connections**.

---

## One Concrete Decision (`limited_surplus`)

In the default golden **Limited Surplus** scenario (`Clinic A` short of **Amoxicillin 500mg** starting at **`h36`**), all events share a single horizon clock measured from forecast origin **`h0`** (`2026-12-06T00:00:00Z`), with planning starting at **`Decision h0`**, dispatch closing at **`h12`**, and the next scheduled supplier shipment arriving later at **`h48`**:

| Stage | Status & timing | Hub B (`LOT-B1`) | Depot C (`LOT-C1`) | Allocated | Remaining unmet |
| --- | --- | --- | --- | --- | --- |
| **Original plan** *(before verification)* | Evaluated at **`Decision h0`** | Held (`90` recorded, unverified; `45` floor) | **`12`** units (`h0 -> h8`) | **`12`** | **`18`** |
| **Hypothetical check** *(what-if at `h4 <= h12`)* | Hub B physically confirms **`50`** units at **`h4`** | `50 - 45` reserve floor = **`5`** transferable | **`12`** units (`h0 -> h8`) | — | — |
| **Recalculated conditional plan** *(after verification)* | Conditional transfer if Hub B confirms **`50`** at **`h4`** | **`5`** units (`h4 -> h12` arrival) | **`12`** units (`h0 -> h8`) | **`17`** | **`13`** |

Why do **50 confirmed units** yield only **5 transferable units**? Hub B carries a **`45`-unit donor reserve floor** (`minimumRetainedUnits = 45`). Shipping more than `5` units would push Hub B below its protected reserve, shifting risk from Clinic A to Hub B’s own patients.

Notice also the clock distinction enforced across the app:
- **`Decision h0`** is the current planning baseline where `LOT-B1` is unverified (`Original plan`).
- **`h4`** is a **hypothetical future check** simulated from `h0` (`h4 <= h12` cutoff), not an event that already happened.
- Conditional transfers from `Hub B` depart only **once verification finishes at `h4`** (`h4 -> h12` arrival over the 8-hour route `R-BA`), while pre-confirmed `Depot C` dispatches at **`h0`** (`h0 -> h8`).

This single walkthrough illustrates the decision mechanics on a deterministic fixture; it is not real-world clinical impact or aggregate system performance.

---

## What the Application Does

| Requirement | Implementation Modules & Pages | Current Scope & Partial Limitations |
| --- | --- | --- |
| **Predictive stockout intelligence** | `src/domain/forecast.ts`, `src/domain/projection.ts`, [ForecastsPage.tsx](src/pages/ForecastsPage.tsx), [OverviewPage.tsx](src/pages/OverviewPage.tsx) | Compares trailing-average vs seasonal-naive point forecasts on synthetic daily usage with empirical `q80` scenario bands (`80th` percentile historical residuals); not calibrated prediction intervals. |
| **Expiry intelligence** | `src/domain/inventory.ts`, `src/domain/eligibility.ts`, [InventoryPage.tsx](src/pages/InventoryPage.tsx) | Tracks per-batch FEFO consumption, uncommitted headroom, count age/staleness, waste due to expiry, and rejects transfers whose arrival shelf life falls below `minShelfLifeAfterArrivalHours`. |
| **Resource redistribution** | `src/domain/allocation.ts`, `src/domain/reserve.ts`, `src/domain/verification.ts`, [VerificationPage.tsx](src/pages/VerificationPage.tsx), [TransfersPage.tsx](src/pages/TransfersPage.tsx) | Ranks timely pre-cutoff stock checks by decision swing, respects explicit reserve floors and donor demand protection windows, and plans single-hop transfers across compatible corridors; multi-hop transshipment is not modeled. |
| **Procurement planning** | `src/domain/procurement.ts`, [ProcurementPage.tsx](src/pages/ProcurementPage.tsx) | Separates pre-delivery bridge gaps before `orderPlacedHour + leadTimeHours` from post-arrival order sizing (`minOrderQty`, `lotMultiple`); assumes deterministic fixed supplier lead times. |
| **Decision explanations** | `src/domain/reasons.ts`, `src/domain/policies.ts`, `src/utils/presentation.ts`, [PolicyComparisonPage.tsx](src/pages/PolicyComparisonPage.tsx) | Emits machine-readable reason codes (`STALE_COUNT`, `DONOR_RESERVE`, `EXPIRY_AT_ARRIVAL`, `CHECK_TOO_LATE`, `VERIFICATION_UNNEEDED`, `LATE_PROCUREMENT`, `RESIDUAL_GAP`) alongside plain-English UI explanations and `Benefit` / `Trade-off` / `Disadvantage` / `Tie` policy labels. |

---

## How Decisions Are Calculated

RESILIA uses **transparent statistical baselines, deterministic simulations, and greedy constrained heuristics**—there are **no trained machine learning weights, neural networks, or external LLM/optimizer APIs**.

```mermaid
flowchart LR
  Fixtures["Seeded Scenarios (src/fixtures/)"] --> Validation["Schema & Bounds (validation.ts)"]
  Validation --> Forecast["Forecast & Burn (forecast.ts, projection.ts)"]
  Forecast --> Verification["Check Ranking (verification.ts)"]
  Verification --> Allocation["FEFO + Reserve Allocation (reserve.ts, eligibility.ts, allocation.ts)"]
  Allocation --> Procurement["Procurement (procurement.ts)"]
  Allocation --> Policies["3-Policy Replay (policies.ts, engine.ts)"]
  Procurement --> State["Shared Simulation Context (src/state/)"]
  Policies --> State
  State --> UI["Seven Warm Ivory Pages (src/pages/)"]
```

- **Forecast selection & validation (`forecast.ts`):** Requires `>= 14` non-missing daily points, `>= 6` eligible rolling origins after `WARMUP_DAYS = 7`, and `>= 3` held-back origins (`70%` selection prefix / `30%` held-back suffix). Strictly past observations (`dayIndex < originDayIndex`) are evaluated using MAE across `trailing-average` (7 non-missing days, handling missing and stockout-censored flags) vs `seasonal-naive` (lag-7 days within a 14-day lookback), breaking ties (`|ΔMAE| <= 1e-9`) toward `trailing-average`. Scenario bounds use the `80th` percentile absolute error from the selection window (`empirical scenario range`).
- **Verification prioritization (`verification.ts`):** Flags lots stale when `verificationRequired === true` or `asOfHour - countTimestampHour >= staleThresholdHours`. Candidate checks are rejected with `CHECK_TOO_LATE` unless `postCheckDispatchHour = Math.max(asOfHour, expectedConfirmationHour) <= dispatchCutoffHour` and at least one compatible route can arrive by `needByHour`. Checks with positive allocation swing across `[plausibleLowUnits, plausibleHighUnits]` are sorted deterministically by `(decisionSwingUnits desc, expectedConfirmationHour asc, donorFacilityId asc, lotId asc)`.
- **Transfer eligibility, reserve & allocation (`eligibility.ts`, `reserve.ts`, `allocation.ts`):** Validates storage compatibility (`ambient`, `cold-chain`, `controlled`), route availability, remaining route capacity, arrival before `needByHour`, and minimum post-arrival shelf life. Donor reserve (`evaluateDonorReserve`) enforces either explicit `minimumRetainedUnits` floors or FEFO surviving units covering `protectionWindowHours` of donor demand plus buffer. Requests are allocated greedily in `(needByHour asc, unmetUnits desc, requestId asc)` order across candidate batches ordered `(confirmed desc, travelHours asc, expiryHour asc, donorFacilityId asc, lotId asc, routeId asc)`. Verified batches dispatch no earlier than `max(dispatchHour, revealedAtHour)`.
- **Procurement (`procurement.ts`):** Sums unmet units strictly before `etaHour` (`bridgeGapUnits` — never erased retroactively by later deliveries) and sizes post-arrival demand to `ceil(max(postEtaDemand, minOrderQty) / lotMultiple) * lotMultiple`.
- **Policy comparison (`policies.ts`):** Evaluates **`ledger-only`** (`Using recorded stock only`), **`always-confirm`** (`Checking every donor`), and **`targeted-verification`** (`Targeted verification`) on identical ground truth (`worldTruth`). Multi-metric deltas classify outcomes as **`Benefit`** (improvement with no worsened metric), **`Trade-off`** (mixed improvement and regression), **`Disadvantage`** (regression with no improvement), or **`Tie`** (identical across unmet need, donor breaches, check count, and expiry waste), kept separate from explicit donor-reserve-first priority rationale.

---

## Run Locally

**Prerequisites:** Node.js `>= 22` (verified on `v25.8.2`, where `vitest@5.1.2` emits a harmless `EBADENGINE` notice) and `npm` (`11.11.1`). No environment variables, `.env` files, API keys, or external services are required.

```powershell
# 1. Install exact lockfile dependencies
npm ci

# 2. Start the interactive development server
npm run dev

# 3. Build and preview the production bundle locally
npm run build; npm run preview -- --host 127.0.0.1
```

- On bash/zsh, replace `;` with `&&` (`npm run build && npm run preview -- --host 127.0.0.1`).
- Default Vite dev URL is `http://localhost:5173`; `npm run preview` serves `dist/` on `http://localhost:4173`.

---

## Explore the Demo

1. **Overview (`#/overview`):** Opens on `Golden: 80 confirmed in time` (`Decision h0`, `Dispatch cutoff h12`). Select `Golden: 50 confirmed in time` in the top scenario selector to examine the mixed reserve-constrained case (`30` needed, `12` confirmed from `Depot C`, `18` uncovered) and click **Review stock count →**.
2. **Verification (`#/verification`):** With `LOT-B1` at `50` units arriving at `h4`, click **Compare plans**. `Original plan (before verification)` remains retained (`12` confirmed / `18` uncovered) beside `Recalculated active plan (after verification)` (`17` confirmed / `13` uncovered). Try changing Confirmation arrival hour to `14` (`> h12` cutoff) and clicking **Recalculate comparison** to observe `CHECK_TOO_LATE` protecting `Depot C = 12` fallback transfers.
3. **Transfers (`#/transfers`):** Inspect the active recalculated transfers (`XFER-001` from `Hub B` departing at `h4` and arriving at `h12`; `XFER-002` from `Depot C` at `h0 -> h8`) and expand `Rejected alternatives & decision constraints`.
4. **Policy Comparison (`#/comparison`):** Switch to `Golden: 50 confirmed in time` (or click **Run benchmark →**) to inspect the **`Trade-off`** finding (`1 fewer donor reserve breach, but 13 more unmet units and 1 additional stock check`) alongside the priority ranking rationale and full 10-scenario breakdown.
5. **Supporting views:** Inspect hourly demand vs inventory on **Forecasts** (`#/forecasts`), batch expiry and count freshness on **Inventory** (`#/inventory`), and pre-delivery bridge gaps (`h36` shortage vs `h48` delivery) on **Procurement** (`#/procurement`).

---

## Verification and Benchmarks

Every command below is reproducible via `package.json`:

| Command | Scope & Role | Latest Observed Outcome (`hardening/final-submission` based on `0aa24a1` / Windows 11) |
| --- | --- | --- |
| `npm run typecheck` | Strict TS checking (`tsconfig.json` & `tsconfig.node.json`) | Passed (`0` errors) |
| `npm run lint` | ESLint across all `.ts` / `.tsx` sources and scripts | Passed (`0` errors, `0` warnings) |
| `npm run test:coverage` | Vitest unit/invariant/UI-state/security-hardening/property/adversarial suite + V8 coverage thresholds | Passed across **18 test files** (**100 / 100** tests, 0 skipped/todo); **100% lines & branches** verified on the 5 thresholded domain modules (`allocation.ts`, `eligibility.ts`, `procurement.ts`, `reserve.ts`, `verification.ts`); `96.23%` stmts / `89.73%` branches / `99.41%` funcs / `96.12%` lines across all `src/domain/*.ts` |
| `npm run build` | Production static compilation (`vite build`) | Passed (44 modules; initial JS `110.30 KiB` gzip as measured by `check:bundle`, CSS `3.30 KiB` gzip) |
| `npm run check:bundle` | Initial asset gzip audit (`<= 500 KiB` budget) | Passed (`110.30 KiB <= 500 KiB`) |
| `npm run bench` | `E1`/`E2` synthetic 20×10×14d benchmark (`384` lots, `44` routes) | Passed (`E2` cold `461–860 ms`, `conserved=true`, `deepStrictEqual` determinism & bounds rejection checks; `E1` 60-run warmed `p95 = 185.9 ms` in a same-host back-to-back comparison against baseline `194.3 ms`). Wall-clock results track host load: `119–239 ms` on an idle machine, `252–390 ms` when OneDrive/Antigravity sync saturates the CPU — an interleaved A/B there showed the same distribution for the unmodified file, so those runs measure the host, not the code. See *Benchmark measurement conditions* below |
| `npm run test:e2e` | Playwright Chromium workflow, branding, responsive overflow, CSP & `@axe-core/playwright` | Passed (**13 / 13** tests, `0` axe violations across 7 pages × `1366`/`768`/`640`/`320` viewports plus expanded disclosures, simulation popover, validation error state & benchmark panel; dynamic `document.title` across all 7 routes; strict `vercel.json` CSP check with `0` violations and `0` console/page errors; `E3` cold-cache median `383.9–452.0 ms` observed, `<= 2000 ms`) |
| `npm run verify` | Runs the complete pipeline sequentially | Exited `0` |

### Benchmark measurement conditions

`npm run bench` is host-sensitive, so results are reported as observed ranges rather than one fixed figure (Intel i3-N305, 8 logical cores, 7.75 GiB RAM, Node `25.8.2`, Windows 11, measured `2026-12-07` on a synthetic 20-facility / 10-medicine / 336 h fixture):

| Condition | `0aa24a1` baseline | `hardening/final-submission` |
| --- | --- | --- |
| `E1` warmed `p95`, same host, back-to-back runs | `194.3 ms` | `185.9 ms` |
| `E1` warmed `p95` during full `npm run verify` (loaded host) | n/a | `235.6 ms` (gate `<= 250 ms`, pipeline exit `0`) |
| `E1` min-of-batch medians, 120 drift-controlled paired iterations | `108.7 ms` | `103.1 ms` (**5.2% faster**) |
| `E1` median, same 120 paired iterations | `123.0 ms` | `127.6 ms` (`3.8%` slower) |
| `E2` cold first run | `438.8–673.7 ms` | `461.4–860.3 ms` |

How the paired measurement works: both branches are loaded into **one Node process** and timed alternately across 120 iterations, alternating which branch runs first. Host load and thermal state therefore affect both branches equally instead of biasing whichever ran later, and each branch is expressed as a per-iteration paired difference rather than two independent averages.

Earlier revisions of this document reported the hardening branch as "consistently ~9% slower" on `E1` medians. That figure **did not reproduce** under drift-controlled measurement. On the paired instrument the candidate was faster on the graded `p95` statistic and on min-of-batch medians, while being `3.8%` slower on the median — a sign flip between estimators that places the difference inside this machine's run-to-run noise (individual runs varied by more than `±100 ms` on a ~`130 ms` workload). CPU profiling found **no new hot spot**: `runLedgerSimulation`, `allocateTransfersWithContext`, and `projectBaselineScenario` all scaled by the same factor as host load, which is the signature of scheduling noise rather than added work. Both branches also produce **byte-identical simulation output** across all 9 scenario categories, confirming the `Int32Array` -> `Float64Array` change alters representation only, never results.

One honest caveat remains: the `<= 250 ms` `p95` gate is host-load sensitive on **both** branches and can exceed the threshold when other applications saturate the CPU; the aggregate pipeline passed it at `235.6 ms` with concurrent load. The `Float64Array` representation is retained because it removes silent 32-bit signed overflow above `2,147,483,647` units (see `tests/unit/security-hardening.test.ts`). No other hot-path change was made.

### Paired Benchmark Observations (Synthetic 10-Scenario Suite)

Across the 10 seeded scenarios in [scenarios.ts](src/fixtures/scenarios.ts), all policies conserve 100% of units (`10/10`), and **targeted verification avoids donor reserve breaches (`0` vs `1` realized breach under `ledger-only`) using `3` checks vs `14` under `always-confirm`**. At the same time, targeted verification incurs **more aggregate unmet units (`160` vs `142` `always-confirm` and `119` `ledger-only`)** because conservative safety rules block unverified or cutoff-late stock:
- **`stale_overcount` (`Trade-off`):** Prevents 1 donor breach vs `ledger-only`, at the cost of 13 more unmet units and 1 check.
- **`stale_undercount` (`Trade-off`):** Spends 1 check to unlock hidden stock, serving 20 additional unmet units (`0` unmet vs `20`).
- **`verification_misses_cutoff` (`Disadvantage` vs `ledger-only`):** Check arrives at `h14 > h12`, so `targeted-verification` saves `Depot C = 12` (`18` unmet) while `always-confirm` loses C too (`30` unmet); `ledger-only` ships unverified Hub B (`0` unmet in this specific truth instance).
- **`verification_no_benefit` (`Disadvantage` vs `ledger-only`):** `LOT-B1` requires verification (`verificationRequired: true`) with `decisionSwingUnits = 0` across `[150, 250]`, so `targeted-verification` skips checking and holds the lot (`30` unmet, `0` checks) while `always-confirm` verifies and serves all `30` (`1` check).

Automated tests and `@axe-core/playwright` scans verify specific assertions and DOM rules; they do **not** guarantee defect-free software, formal security certification, or manual screen-reader UX validation across assistive technologies.

---

## Scope and Limitations

- **Synthetic data only:** All facility histories, stock lots, `worldTruth` values, and transport corridors are deterministic fixtures. Forecast performance on synthetic histories does not establish predictive validity on real hospital EHR/WMS datasets.
- **No external integrations:** No authentication, backend API, telemetry, database persistence, or live ordering/transfer dispatch exists; refreshing the browser resets UI inputs to defaults.
- **Bounded problem size & numeric guards:** Scenarios exceeding `50` facilities, `30` medicines, `1000` lots, `500` routes, `1440` horizon/protection-window hours (`MAX_PROTECTION_WINDOW_HOURS`), `1500` reserve rules (`MAX_RESERVE_RULES`), `1,000,000` quantity units (`MAX_QUANTITY`), or `87,600` hour values (`MAX_HOUR_VALUE`) fail validation explicitly (`BOUND_EXCEEDED`). Demand accumulation uses `Float64Array`, `planProcurement` enforces finite/integer guards, and UI inputs enforce strict ASCII integer validation.
- **Heuristic single-hop solver:** Transfers allocate greedily without global MIP optimization across competing routes or multi-hop relay legs, and `verificationRequired: true` batches with `decisionSwingUnits = 0` remain unshipped under targeted verification.
- **Human decision support:** Simulated outputs require human coordinator judgment before acting in real clinical supply operations.

---

## Deployment and Project Structure

RESILIA compiles to a static client-side bundle in `dist/` for Vercel hosting (`https://resilia-health.vercel.app/`, currently serving `main`; `hardening/final-submission` is verified locally on top of `0aa24a1` and pending push/deployment) using hash routing (`#/overview` through `#/comparison`) so direct browser refreshes work without server rewrite rules.

Security and runtime hardening in `hardening/final-submission` includes:
- **HTTP security headers ([vercel.json](vercel.json)):** `Strict-Transport-Security`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-Permitted-Cross-Domain-Policies`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and a strict `Content-Security-Policy` without `'unsafe-inline'` or `data:`.
- **UI & domain safeguards:** React `ErrorBoundary` fallback, domain upper bounds (`MAX_QUANTITY`, `MAX_HOUR_VALUE`, `MAX_PROTECTION_WINDOW_HOURS`, `MAX_RESERVE_RULES`), `Float64Array` demand accumulation, `planProcurement` finite/integer guards, strict ASCII integer UI validation, and regression tests in `tests/unit/security-hardening.test.ts`.

```text
.
├── index.html                  # Document metadata, favicons, OG/Twitter tags
├── vercel.json                 # Defensive HTTP security headers for static hosting
├── public/
│   ├── favicon.ico             # 16x16 + 32x32 RESILIA symbol favicon
│   ├── favicon-32x32.png
│   ├── apple-touch-icon.png    # 180x180 touch icon on Warm Ivory canvas
│   └── brand/                  # Horizontal lockup, symbol mark, dark-card & OG preview PNGs
├── src/
│   ├── components/             # Shared Brand component and AppShell navigation/disclosure
│   ├── domain/                 # Pure deterministic simulation modules (zero DOM/network I/O)
│   ├── fixtures/               # Golden Verify-Before-Transfer & 10-scenario benchmark suites
│   ├── pages/                  # Seven focused views (Overview .. Policy Comparison)
│   ├── state/                  # Hash router and cross-page SimulationContext store
│   ├── styles/                 # Warm Ivory editorial stylesheet and breakpoints
│   └── utils/                  # Presentation helpers and reason labels
├── scripts/                    # E1/E2 benchmark runner and E3 bundle size check
├── tests/
│   ├── unit/                   # Vitest domain, invariant, UI state, and security-hardening tests
│   └── e2e/                    # Playwright workflow, branding, responsive & axe tests
└── docs/
    └── EVIDENCE.md             # Baseline audit & traceability notes
```

---

## Attribution and License

- **Author:** Mohamed Kaif ([`mohamed-kaif-1`](https://github.com/mohamed-kaif-1)).
- **Core stack:** React, TypeScript, Vite, Vitest, Playwright, and `@axe-core/playwright`.
- **Development tooling:** Implemented with assistance from Google Antigravity during iterative engineering, testing, and documentation review.
- **License & trademark notice:** No `LICENSE` file is currently present in this repository (standard copyright defaults apply until a license is added). No trademark registration or legal exclusivity is claimed for the RESILIA logo assets.
