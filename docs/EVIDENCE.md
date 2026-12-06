# RESILIA — Verification & Adjudication Evidence

**Candidate Code Commit SHA:** `492a86116d5ccc022dd07b9c416af1929c4d61ba` (branch `main`)  
**Documentation & Evidence Commit:** Updated in follow-up commit on top of `492a86116d5ccc022dd07b9c416af1929c4d61ba`  
**Candidate Status:** `LOCAL CANDIDATE` (all 19 local engineering rows verified `95 / 95`; remote `R1` `0 / 5` `UNVERIFIED` pending public single-branch push confirmation)

---

## 1. Environment & Hardware Baseline

| Attribute | Measured Value |
| --- | --- |
| Operating System | `win32 10.0.26300 (x64)` (Windows 11) |
| CPU | `Intel(R) Core(TM) i3-N305` (8 logical cores) |
| RAM | `7.75 GiB` |
| Node.js | `v25.8.2` |
| npm | `11.11.1` |
| Vite / Vitest / Playwright | `vite 8.4.1`, `vitest 5.1.2`, `@playwright/test 1.65.2`, `@axe-core/playwright 4.14.1` |

---

## 2. Scorecard Summary (20 Rows × 5 Points)

- **Product Engineering Subtotal:** **`95 / 95`** (19 / 19 local rows `PASS`)
- **Total Internal Score:** **`95 / 100`** (`R1` Release = `0 / 5` `UNVERIFIED` until remote push is verified)
- **Status:** **`LOCAL CANDIDATE`**

| Row | Score | Status | Exact Command / Mechanism | Commit SHA | Result Location |
| --- | --- | --- | --- | --- | --- |
| Alignment A1 | 5 / 5 | PASS | `npm test` (`tests/unit/forecast.test.ts`, `projection.test.ts`), `npm run test:e2e` (`tests/e2e/dashboard.spec.ts`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-3`, `src/domain/forecast.ts`, `src/domain/projection.ts` |
| Alignment A2 | 5 / 5 | PASS | `npm test` (`tests/unit/inventory.test.ts`, `projection.test.ts`), `npm run test:e2e` (`tests/e2e/dashboard.spec.ts`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-3`, `src/components/LotExpiryPanel.tsx` |
| Alignment A3 | 5 / 5 | PASS | `npm test` (`tests/unit/verification.test.ts`, `policies.test.ts`), `npm run test:e2e` (`tests/e2e/dashboard.spec.ts`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-3`, `src/fixtures/golden.ts` |
| Alignment A4 | 5 / 5 | PASS | `npm test` (`tests/unit/procurement.test.ts`, `policies.test.ts`), `npm run test:e2e` (`tests/e2e/dashboard.spec.ts`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-3`, `src/domain/procurement.ts` |
| Alignment A5 | 5 / 5 | PASS | `npm test` (`tests/unit/reasons.test.ts`, `policies.test.ts`), `npm run test:e2e` (`tests/e2e/dashboard.spec.ts`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-3`, `src/domain/reasons.ts`, `src/domain/policies.ts` |
| Code quality C1 | 5 / 5 | PASS | `npm run typecheck && npm run lint && npm run build` | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-4` |
| Code quality C2 | 5 / 5 | PASS | `git grep` domain boundary scan (`src/domain/` zero React/DOM/browser/network imports) + `ObservedLot` / `WorldLotTruth` isolation | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-4` |
| Code quality C3 | 5 / 5 | PASS | Clean `git clone` to isolated temp dir -> `npm ci && npm test && npm run build && npm run preview` (HTTP 200), kit absent | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-4`, `.git/resilia-progress.json` |
| Efficiency E1 | 5 / 5 | PASS | `npm run verify` -> `npm run bench` (30 warmed runs on 20x10x336h x 3 policies: `p95 = 142.272 ms <= 250 ms`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-5` |
| Efficiency E2 | 5 / 5 | PASS | `npm run bench` (cold run `382.49 ms`, `deepStrictEqual` determinism, `BOUND_EXCEEDED` rejections) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-5` |
| Efficiency E3 | 5 / 5 | PASS | `npm run check:bundle` (`96.93 KiB` initial JS gzip `<= 500 KiB`) + `npm run test:e2e` (`521.11 ms` median cold-cache `<= 2000 ms`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-5` |
| Testing T1 | 5 / 5 | PASS | `npm run test:coverage` (100% lines & 100% branches across all 5 T1 modules; 0 `.skip`/`.todo`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-6` |
| Testing T2 | 5 / 5 | PASS | `npm test` (`tests/unit/invariants.test.ts` — 8/8 invariant suites passed) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-6` |
| Testing T3 | 5 / 5 | PASS | `npm test` (`tests/unit/forecast.test.ts`, `inventory.test.ts`, `projection.test.ts`) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-6` |
| Testing T4 | 5 / 5 | PASS | `npm run test:e2e` (`tests/e2e/dashboard.spec.ts`, `a11y-perf.spec.ts` — 8/8 Playwright tests passed, 0 page errors) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-6` |
| Security S1 | 5 / 5 | PASS | `npm test` (`validation.test.ts`, `invariants.test.ts`), `git grep` secret/PII scan (exit 1, 0 matches), `git ls-files` kit scan (empty) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-7` |
| Security S2 | 5 / 5 | PASS | `npm audit --omit=dev` (exit 0, `found 0 vulnerabilities`) + `git grep` zero external API calls in `src/` | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-7` |
| Accessibility X1 | 5 / 5 | PASS | `npm run test:e2e` (`@axe-core/playwright` on desktop 1280x800 pre/post-reveal/suite & mobile 360x800: 0 serious/critical violations) | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-8` |
| Accessibility X2 | 5 / 5 | PASS | Manual code & CSS inspection (`src/styles/app.css`, `src/components/*.tsx`) + Playwright keyboard Tab/Enter/Space & 360px overflow tests | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-8` |
| Release R1 | 0 / 5 | UNVERIFIED | Local measurements recorded (`1` branch `main`, `278.22 KiB` objects, `630.78 KiB` tracked); `ls-remote origin` empty pending user push | `492a86116d5ccc022dd07b9c416af1929c4d61ba` | `docs/EVIDENCE.md#section-9` |

---

## 3. Feature-to-Test-to-Evidence Traceability Table (A1–A5)

| Feature | Implementation Modules | Automated Tests | Evidence Path / Verification |
| --- | --- | --- | --- |
| **P1: Demand forecasting, stockout projection & empirical range** | `src/domain/forecast.ts`, `src/domain/projection.ts`, `src/components/ShortageTimeline.tsx` | `tests/unit/forecast.test.ts` (7 tests), `tests/unit/projection.test.ts` (4 tests), `tests/e2e/dashboard.spec.ts` | Rolling-origin MAE selection, anti-leakage cutoff, censored fallback, `q80` empirical band, `Hour 36` & `No stockout within horizon` UI checks |
| **P2: FEFO lot inventory & expiry waste projection** | `src/domain/inventory.ts`, `src/domain/projection.ts`, `src/components/LotExpiryPanel.tsx` | `tests/unit/inventory.test.ts` (5 tests), `tests/unit/invariants.test.ts` (conservation & expiry tests), `tests/e2e/dashboard.spec.ts` | FEFO earliest-expiry sorting, mid-horizon facility & in-transit expiry waste, unit conservation (`delta === 0`) |
| **P3: Transfer eligibility, donor reserve & shared-ledger allocation** | `src/domain/eligibility.ts`, `src/domain/reserve.ts`, `src/domain/allocation.ts` | `tests/unit/eligibility.test.ts` (4 tests), `tests/unit/reserve.test.ts` (4 tests), `tests/unit/allocation.test.ts` (3 tests), `tests/unit/invariants.test.ts` | 100% line/branch T1 coverage; explicit-floor & FEFO demand+buffer reserve checks; cumulative ledger bounds |
| **P4: Expedited procurement sizing, ETA & late-order visibility** | `src/domain/procurement.ts`, `src/components/TransferProcurementPanel.tsx` | `tests/unit/procurement.test.ts` (3 tests), `tests/unit/policies.test.ts` (3 tests), `tests/e2e/dashboard.spec.ts` | 100% line/branch T1 coverage; MOQ/lot-multiple rounding; `LATE_PROCUREMENT` flagged when ETA > first shortage |
| **P5: Typed decision reasons & simulated-only labeling** | `src/domain/reasons.ts`, `src/domain/types.ts`, `src/components/HeaderBar.tsx`, `src/components/TransferProcurementPanel.tsx` | `tests/unit/reasons.test.ts` (2 tests), `tests/e2e/dashboard.spec.ts` | All 16 stable `DecisionReasonCode`s with structured `evidence`; `SIMULATED DECISION SUPPORT` banner on initial render |
| **P6: Golden branches, verification ranking & 3-policy comparison** | `src/domain/verification.ts`, `src/domain/policies.ts`, `src/domain/engine.ts`, `src/fixtures/golden.ts`, `src/fixtures/scenarios.ts`, `src/components/VerificationWorkbench.tsx`, `src/components/PolicyComparisonTable.tsx` | `tests/unit/verification.test.ts` (5 tests), `tests/unit/policies.test.ts` (3 tests), `tests/e2e/dashboard.spec.ts` | Exact golden arithmetic (`80 -> B=30, C=0, gap=0`; `50 -> B=5, C=12, gap=13`; `h=14 -> B=0, C=12, gap=18`); live reveal/delay/reset; 10-scenario paired suite |

---

## 4. Code Quality & Clean Clone Verification (C1, C2, C3)

### C1 — Build, Typecheck & Lint (`492a86116d5ccc022dd07b9c416af1929c4d61ba`)
- `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`): exit `0`, 0 errors.
- `npm run lint` (`eslint .`): exit `0`, 0 errors, 0 warnings.
- `npm run build` (`tsc --noEmit && vite build`): exit `0`, 37 modules transformed in `876 ms`.

### C2 — Domain Boundary & Hidden-Truth Isolation Audit
- Command: `git grep -n -E "(from ['\"]react|react-dom|window\.|document\.|localStorage|sessionStorage|fetch\()" -- src/domain/`
  - Exit code `1` (zero matches): `src/domain/` has zero React, DOM, storage, or network imports.
- Hidden-truth isolation: Planning interfaces accept `ObservedLot` (`src/domain/types.ts:48-60`) without `physicalTotalUnits`. Only `WorldLotTruth` (`src/domain/types.ts:66-70`) holds physical truth, consumed strictly during exogenous policy execution (`simulatePhysicalLedger`) or post-reveal simulation (`policies.ts`, `engine.ts`).

### C3 — Clean Clone Verification Procedure
- Executed from an isolated temporary clone outside the workspace (containing zero `resilia-kit/` or `RESILIA-Antigravity-Build-Kit.zip` files) following `README.md`:
  ```bash
  git clone --branch main --single-branch "<repo>" "<temp_clean_clone>"
  cd "<temp_clean_clone>"
  npm ci
  npm test
  npm run build
  npm run preview -- --host 127.0.0.1
  ```
- Exact result recorded in `.git/resilia-progress.json` under task `05.03` after commit.

---

## 5. Performance & Bundle Measurements (E1, E2, E3)

### E1 & E2 — `npm run bench` (`492a86116d5ccc022dd07b9c416af1929c4d61ba`, executed inside `npm run verify`)
- **Fixture (`src/fixtures/benchmarkFixture.ts`):** `20 facilities, 10 medicines, 336 hours (14 days), 384 lots, 44 routes, 4088 daily history records, 3 policy replays`
- **[E2] Cold first run:** `382.49 ms`
- **[E2] Cold run summary:** `ledger-only unmet=21889, always-confirm unmet=23790, targeted-verification unmet=21806, conserved=true`
- **[E2] Determinism check (`assert.deepStrictEqual`):** `PASSED`
- **[E2] Bounds rejection checks (`> MAX_FACILITIES`, `> MAX_MEDICINES`, `> MAX_HORIZON_HOURS`):** `PASSED` (`BOUND_EXCEEDED` + `runScenarioSimulation` throws `/Invalid ScenarioInput/`)
- **[E1] Warmed benchmark (30 runs after 3 warmup runs):**
  - Raw samples (ms): `[157.536,100.609,105.616,92.527,67.321,83.654,86.252,86.439,112.091,94.588,107.366,119.333,142.272,99.403,98.38,111.793,99.227,124.489,92.991,116.445,105.301,115.597,96.15,112.587,105.511,114.721,119.59,109.957,111.896,104.555]`
  - Summary (ms): **`min = 67.321 | median = 105.564 | p95 = 142.272 | max = 157.536`** (threshold `<= 250 ms` -> **`PASSED`**)

### E3 — Production Bundle & Cold-Cache Browser Usability
- **`npm run check:bundle` (`scripts/check-bundle.ts`):**
  - `[JS] /assets/index-DrvzNcrY.js`: `raw = 359462 B (351.04 KiB)`, `gzip = 99253 B (96.93 KiB)` (threshold `<= 500 KiB` -> **`PASSED`**)
  - `[CSS] /assets/index-Dp2d8-eH.css`: `raw = 12376 B (12.09 KiB)`, `gzip = 3082 B (3.01 KiB)`
  - Combined initial assets gzip: `102335 B (99.94 KiB)`
- **`npm run test:e2e` (`tests/e2e/a11y-perf.spec.ts` E3 across 5 fresh cold-cache Chromium contexts against `vite preview`):**
  - Raw samples (ms): `[572.64, 495.9, 521.11, 541.35, 477.48]`
  - **Median:** **`521.11 ms`** | **Max:** `572.64 ms` (threshold `<= 2000 ms` -> **`PASSED`**)

---

## 6. Test Suite & Coverage Evidence (T1, T2, T3, T4)

### T1 — `npm run test:coverage` (`492a86116d5ccc022dd07b9c416af1929c4d61ba`)
- **Result:** 13 test files passed, **57 tests passed**, **0 `.skip` / `.todo`** (`Select-String -Path "tests/**/*.ts" -Pattern "\.(skip|todo)\("` empty).
- **T1 Enforced Domain Modules (`vitest.config.ts` 100% thresholds):**

| Module | % Stmts | % Branch | % Funcs | % Lines | Status |
| --- | --- | --- | --- | --- | --- |
| `src/domain/allocation.ts` | 100.00 | 100.00 | 100.00 | 100.00 | PASS |
| `src/domain/eligibility.ts` | 100.00 | 100.00 | 100.00 | 100.00 | PASS |
| `src/domain/procurement.ts` | 100.00 | 100.00 | 100.00 | 100.00 | PASS |
| `src/domain/reserve.ts` | 100.00 | 100.00 | 100.00 | 100.00 | PASS |
| `src/domain/verification.ts` | 100.00 | 100.00 | 100.00 | 100.00 | PASS |
| **All domain files** | **94.29** | **86.31** | **98.78** | **94.11** | PASS |

### T2 & T3 — Invariants, Backtest Leakage & Boundary Tests
- `tests/unit/invariants.test.ts` (8 tests): hourly unit conservation (`delta === 0`), non-negative stock/commitments, no expired arrivals, aggregate route/lot caps, deterministic replay, and multi-scenario policy conservation.
- `tests/unit/forecast.test.ts` (7 tests) & `tests/unit/inventory.test.ts` (5 tests) & `tests/unit/projection.test.ts` (4 tests): anti-leakage rolling-origin cutoff, missing vs zero vs censored observations, sparse fallback/insufficient-history, expiry at arrival vs post-arrival shelf life, and empty/zero-demand handling.

### T4 — End-to-End Browser Suite (`npm run test:e2e`)
- `tests/e2e/dashboard.spec.ts` (4 tests) + `tests/e2e/a11y-perf.spec.ts` (4 tests): **8 / 8 passed** in `31.9s` with zero uncaught `pageerror`s, verifying all 3 golden branches, interactive physical count & confirmation hour inputs, FEFO queue, chart table equivalent, 3-policy suite drawer, and reset.
- Proxy-resilience check (`http_proxy=http://127.0.0.1:9999`, `https_proxy=http://127.0.0.1:9999` with `tests/e2e/dashboard.spec.ts`): 4 / 4 passed in `7.2s`.

---

## 7. Security & Dependency Audit (S1, S2)

### S1 — Input Validation, Bounds, Secrets/PII & Kit Exclusion
- Validation & bounds tests: `tests/unit/validation.test.ts` (8 tests) + `scripts/bench-sim.ts` (`> MAX_FACILITIES`, `> MAX_MEDICINES`, `> MAX_HORIZON_HOURS` rejected with `BOUND_EXCEEDED`).
- Static secret/PII scan:
  `git grep -n -I -E "(AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{36}|-----BEGIN (RSA|EC|OPENSSH|PRIVATE) KEY-----|api[_-]?key\s*[:=]|password\s*[:=]|secret\s*[:=]|ssn\s*[:=])" -- ":!docs/EVIDENCE.md"` -> exit code `1` (0 matches).
- Kit leakage check:
  `git ls-files -- resilia-kit/ RESILIA-Antigravity-Build-Kit.zip` -> empty; `git check-ignore -v resilia-kit/ RESILIA-Antigravity-Build-Kit.zip` confirms both ignored in `.git/info/exclude` lines 8–9.

### S2 — Runtime Dependency & External Call Audit
- `npm audit --omit=dev`: exit code `0` — `found 0 vulnerabilities` (`dependencies`: `react@19.3.1`, `react-dom@19.3.1`).
- External network call scan:
  `git grep -n -E "(fetch\(|XMLHttpRequest|WebSocket|https?://)" -- src/` -> exit code `1` (0 matches; zero runtime API calls, zero telemetry, zero remote requests).

---

## 8. Accessibility Evidence (X1, X2)

### X1 — Automated `axe-core` Audit (`tests/e2e/a11y-perf.spec.ts`)
- Desktop (`1280x800`) pre-reveal, post-reveal, and 10-scenario suite drawer expanded: **0 serious/critical violations**.
- Mobile (`360x800`) pre-reveal and post-reveal: **0 serious/critical violations**.

### X2 — Manual Code, Keyboard & Responsive Inspection
- **Contrast & Tokens (`src/styles/app.css:1-35, 391-440`):** Dark primary/secondary/muted text tokens (`#0f2338`, `#243b53`, `#486077`) on `#ffffff` / `#edf1f6` / `#f4f6f9` surfaces and semantic chips (`--warn-text: #713f12` on `#fef3c7`, `--critical-text: #7f1d1d` on `#fee2e2`, `--success-text: #14532d` on `#dcfce7`, `--info-text: #0c4a6e` on `#e0f2fe`).
- **Visible Focus & Skip Link (`src/styles/app.css:66-90`, `src/App.tsx:188-190`):** Global `:focus-visible { outline: 3px solid #005fcc; outline-offset: 2px; }` and skip link (`Skip to main dashboard content` targeting `#main-workspace`) moving onto screen on `:focus`.
- **Keyboard & Accessible Names (`src/components/HeaderBar.tsx:62-93`, `VerificationWorkbench.tsx:82-155`, `PolicyComparisonTable.tsx:43-53`, `tests/e2e/a11y-perf.spec.ts:85-172`):** Explicit `<label htmlFor>` bindings on all inputs/selects (`Scenario Preset`, `Facility / Medicine Series`, `Simulated Physical Count`, `Confirmation Arrival Hour`), `aria-describedby` hints, `aria-expanded` on drawer toggle, verified end-to-end via Tab / Shift+Tab / Space / Enter.
- **Landmarks, Live Status & Chart Text Alternative (`src/App.tsx:207`, `HeaderBar.tsx:41, 125-132`, `ShortageTimeline.tsx:284-393`):** `<header>`, `<main id="main-workspace" aria-label="RESILIA Coordinator Workspace">`, `<section aria-labelledby>` panels, `role="status" aria-live="polite"` status banner, SVG `role="img" aria-label`, and paired scrollable HTML `<table data-testid="hourly-timeline-table">` inside `tabIndex={0} role="region"`.
- **Mobile `360px` & Reduced Motion (`src/styles/app.css:43-48, 541-550, 789-831`):** `overflow-x: clip`, single-column collapse below `960px`, full-width stacked header controls below `520px`, horizontal scroll confined to `.table-scroll-region`, and `@media (prefers-reduced-motion: reduce)` disabling transitions/transforms. Verified `scrollWidth <= innerWidth` at `360x800` across pre-reveal, post-reveal, and expanded suite drawer.

---

## 9. Release & Repository Size Measurements (R1 — `UNVERIFIED` Local)

| Metric | Observed Value |
| --- | --- |
| Local branches (`git branch -a`) | `* main` (single branch) |
| Local Git objects (`git count-objects -vH`) | `count: 171`, `size: 278.22 KiB`, `packs: 0`, `garbage: 0` |
| Tracked snapshot size (`git ls-files` byte sum) | `645922 B` (`630.78 KiB`, well below `10 MB` limit) |
| Remote status (`git -c http.sslBackend=openssl ls-remote --heads origin`) | Empty (exit `0`, 0 remote heads) — **R1 remains `UNVERIFIED` (`0 / 5`)** until user pushes `main` to public `https://github.com/mohamed-kaif-1/Resilia.git` |
