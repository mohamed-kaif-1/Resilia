# RESILIA — Verification & Adjudication Evidence

**UI & Hardening Status:** Seven-page Warm Ivory interface (`Overview`, `Forecasts`, `Inventory`, `Verification`, `Transfers`, `Procurement`, `Policy Comparison`) connected to the pure TypeScript domain engine (`src/domain/*.ts`), integrated with RESILIA brand assets, React `ErrorBoundary` fallback, domain/UI boundary guards, and strict `vercel.json` HTTP security headers.  
**Branch & Release Status:** Verified locally on branch `hardening/final-submission` (based on `0aa24a1`). Public GitHub `main` (`https://github.com/mohamed-kaif-1/Resilia.git`) is currently deployed at `https://resilia-health.vercel.app/`; the `hardening/final-submission` updates are not yet pushed to `main` or live on Vercel.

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

## 2. Feature-to-Page-to-Test Traceability

| Feature | Implementation Modules | Automated Tests |
| --- | --- | --- |
| **Shared shell, routing & state** | `src/App.tsx`, `src/state/router.ts`, `src/state/SimulationContext.tsx`, `src/state/simulationStore.ts`, `src/components/shell/AppShell.tsx` | `tests/unit/ui-state.test.ts`, `tests/e2e/dashboard.spec.ts`, `tests/e2e/a11y-perf.spec.ts` |
| **Page 1: Overview (case-first)** | `src/pages/OverviewPage.tsx`, `src/utils/presentation.ts` | `tests/unit/ui-state.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 2: Forecasts (chart-first)** | `src/domain/forecast.ts`, `src/domain/projection.ts`, `src/pages/ForecastsPage.tsx` | `tests/unit/forecast.test.ts`, `tests/unit/projection.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 3: Inventory (medicine workspace)** | `src/domain/inventory.ts`, `src/domain/projection.ts`, `src/pages/InventoryPage.tsx` | `tests/unit/inventory.test.ts`, `tests/unit/invariants.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 4: Verification (before & after)** | `src/domain/verification.ts`, `src/pages/VerificationPage.tsx` | `tests/unit/verification.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 5: Transfers (expandable routes)** | `src/domain/eligibility.ts`, `src/domain/reserve.ts`, `src/domain/allocation.ts`, `src/pages/TransfersPage.tsx` | `tests/unit/eligibility.test.ts`, `tests/unit/reserve.test.ts`, `tests/unit/allocation.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 6: Procurement (timing-first)** | `src/domain/procurement.ts`, `src/pages/ProcurementPage.tsx` | `tests/unit/procurement.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 7: Policy Comparison** | `src/domain/policies.ts`, `src/domain/engine.ts`, `src/pages/PolicyComparisonPage.tsx` | `tests/unit/policies.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Security headers, bounds & hardening** | `vercel.json`, `src/App.tsx`, `src/domain/types.ts`, `src/domain/validation.ts`, `src/domain/procurement.ts`, `src/domain/inventory.ts`, `src/domain/reserve.ts`, `src/domain/allocation.ts`, `src/state/simulationStore.ts` | `tests/unit/security-hardening.test.ts`, `tests/unit/ui-state.test.ts`, `tests/e2e/a11y-perf.spec.ts` |

---

## 3. Verified Quality Gates

### Build, Typecheck, Lint & Coverage (`npm run verify`)
- `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`): Passed (`0` errors).
- `npm run lint` (`eslint .`): Passed (`0` errors, `0` warnings).
- `npm run test:coverage`: Passed across **18 test files** (**100 / 100 tests passed**, 0 skipped/todo); **100% lines & branches** verified across all 5 thresholded domain modules (`allocation.ts`, `eligibility.ts`, `procurement.ts`, `reserve.ts`, `verification.ts`); `src/domain/*.ts` overall `96.23%` stmts, `89.73%` branches, `99.41%` funcs, `96.12%` lines.
- `npm run build` & `npm run check:bundle`: 44 modules built; initial JS `110.30 KiB` gzip (`<= 500 KiB` budget), CSS `3.30 KiB` gzip.
- `npm run bench`: `E2` cold `461–860 ms` (`conserved=true`, `deepStrictEqual` determinism and bounds rejection checks passed); `E1` 60-run warmed `p95 = 185.9 ms` on the 20-facility / 10-medicine / 336h / 3-policy fixture, against baseline `0aa24a1` at `194.3 ms` on the same host in back-to-back runs (gate `<= 250 ms`). Wall-clock p95 is host-sensitive: an interleaved A/B while OneDrive/Antigravity sync saturated the CPU produced medians of 195–208 ms for the pre-refactor file and 190–215 ms for the refactored one, with p95 in the `252–390 ms` range for both versions. Those runs measure the machine, not the change.
- **Performance-regression claim withdrawn.** A previously reported "~9% median overhead" for the `Float64Array` change did not reproduce under drift-controlled measurement. Loading both branches into one process and alternating 120 paired iterations gave a median of `127.6 ms` (hardened) vs `123.0 ms` (baseline) — `3.8%` — while min-of-batch medians gave `103.1 ms` vs `108.7 ms`, i.e. the hardened branch `5.2%` **faster**, and the hardened branch won `53` of `120` pairs. The sign flip between estimators places the difference inside this machine's run-to-run noise rather than in added work.
- **No new hot spot.** CPU profiling of both branches showed `runLedgerSimulation`, `allocateTransfersWithContext`, and `projectBaselineScenario` scaling by the same factor as host load, rather than a new function appearing in the profile. The single largest `p95` term is host contention on a shared desktop, not the algorithm.
- **Behavioural equivalence.** Both branches produce byte-identical simulation output across all 9 scenario categories, so the `Int32Array` -> `Float64Array` change alters numeric representation only and never results. The safer representation is retained for its 32-bit overflow fix; no threshold was changed and no test was weakened.

### Accessibility, Responsive Widths & End-to-End Browser Verification (`npm run test:e2e`)
- **13 / 13** Playwright Chromium tests passed with `0` console/page errors:
  - Cross-page state persistence, browser Back/Forward, direct hash-route loading, scenario switching, Reset, brand asset loading, `RESILIA home` keyboard navigation, and dynamic `document.title` across all 7 routes.
  - Before-and-after verification snapshot stability, live count/hour validation, and outdated-result flagging when editing inputs without recalculating.
  - Inventory search, empty states, batch details, and direct link from outdated stock to Verification.
  - Expandable disclosures across Forecasts, Inventory, Transfers, Procurement, and Policy Comparison (including `Trade-off` classification).
  - `@axe-core/playwright` (`0` violations across **all severities**: minor, moderate, serious, critical) across all 7 pages at **`1366x900`**, **`768x1024`**, **`640x450`**, and **`320x640`** (reflow) plus expanded disclosures, simulation popover, validation error state, and benchmark panel; zero horizontal overflow (`scrollWidth <= innerWidth`), including `0px` horizontal overflow under `200%` CSS zoom (`style.zoom = 2` on `1280x800`).
  - Strict `vercel.json` CSP route-interception check across all 7 routes and interactive states with `0` violations and `0` console/page errors.
  - Mobile navigation drawer Tab/Shift+Tab focus trap, background `inert`, `Escape` focus return, and keyboard-only navigation with visible `:focus-visible` outlines (`#25221E` on `#FAF8F3` = 14.92:1 contrast).
  - `E3` cold-cache local usability median **`383.9–452.0 ms <= 2000 ms`** (host-load dependent; measured across runs on this host).

### Advanced Engineering Audit (static analysis, mutation, property testing)

Tooling was installed in an isolated, git-excluded directory so it never became a project dependency or shipping artifact. Availability on this host is recorded honestly:

| Tool | Purpose | Result on this host |
| --- | --- | --- |
| `madge` | Circular dependency detection | **Ran** — `0` circular dependencies across 32 modules |
| `jscpd` | Duplicate code detection | **Ran** (v3; v5 native binary fails to spawn) — `2.79%` duplicated lines, concentrated in fixture data literals |
| TypeScript compiler API | Unused/dead export analysis (Knip substitute) | **Ran** — `219` exported declarations analysed, **`0` dead runtime code**; the only artefact is `export` keywords on internally-used helpers and type contracts |
| Hand-rolled mutation harness | Mutation testing (Stryker substitute) | **Ran** — Stryker 10 hung during plugin resolution in the isolated env; a 10-mutant harness over `reserve.ts` killed **10 / 10** (100%) decision-logic mutants, source restored byte-for-byte |
| `fast-check` | Property-based testing | **Ran** — `4` property suites, `120` random ledgers for conservation, `80` for allocation safety, plus determinism and overflow properties |
| `axe-core` + Playwright | Accessibility | **Ran** — `0` violations across 7 routes at desktop and mobile against real production headers |
| Semgrep | Static security analysis | **Unavailable** — only a 2023 wheel (1.38.0) could be installed and its registry rule sets failed to resolve. Substituted with manual adversarial review, targeted pattern scans, and a browser-enforced CSP test |
| Knip | Dead code / unused deps | **Blocked** — its native parser is blocked by a Windows Application Control policy (`An Application Control policy has blocked this file`). Substituted with the TypeScript-API scanner above |

**Established findings and their status**

- **Shared mutable state in `reserve.ts` (fixed).** `computeMaxTransferableCore` used four module-level scratch arrays, making it silently non-reentrant. It now takes an explicit, caller-owned `TransferableWorkspace`; the allocation context owns one instance and reuses it (so no per-call allocation in the hot path), and one-off callers get a fresh workspace by default. Regression tests cover workspace reuse, interleaved independent workspaces, shrinking donor sets, and boundedness. Behaviour is unchanged: all 9 scenario categories still produce byte-identical output versus baseline `0aa24a1`.
- **Adversarial input handling (verified).** Duplicate lot IDs are rejected (`DUPLICATE_ID`); unsafe integers are rejected by the quantity bound; hours beyond `MAX_HOUR_VALUE`, non-finite demand and negative committed units are rejected; an empty dataset is accepted and yields zeroed, conserved metrics. Hostile identifiers (`__proto__`, `constructor`, `prototype`) are accepted as data, do not crash the planner, and leave `Object.prototype` unchanged — the domain uses `Map` keys and typed-array indices, never plain-object keying of untrusted IDs.
- **Aggregate bound.** With `MAX_QUANTITY = 1e6` and the largest record count at 20,000, any legal aggregate tops out at `2e10`, five orders of magnitude below the `9.007e15` safe-integer ceiling. This is asserted as a test so the numeric argument cannot silently rot.
- **No dead code, no cycles, low duplication.** Duplication that remains is inside synthetic fixture data (repeated lot literals), where factoring it out would obscure the scenario definitions rather than improve them.
- **Complexity.** Measured at strict thresholds (complexity 12, depth 4): the domain layer's largest functions are `runLedgerSimulation` (79) and `allocateTransfersWithContext` (71), both deliberately flat loop-and-branch simulators covered at 100% on their decision paths; the presentation layer's page components are large but declarative JSX. No refactor was performed for metric optics.
- **CI.** `.github/workflows/ci.yml` adds typecheck, lint, coverage thresholds, build, bundle budget, dependency audit and a secret-pattern scan on push/PR, pinned to Node 24 (vitest 5 supports `^22.12 || ^24 || >=26`; the local Node 25 is outside that range). E2E and the benchmark remain pre-release local gates because they need a browser and a quiet host. **The workflow has not been executed remotely.**

### Contrast Verification (WCAG 2.1)
- `#25221E` on `#FAF8F3`: **14.92:1** (`#25221E` on `#F0EBE3`: **13.34:1**)
- `#625B52` on `#FAF8F3`: **6.31:1** (`#625B52` on `#F0EBE3`: **5.64:1**)
- `#FFFFFF` on `#6B442B`: **8.44:1**
- Status pairs: Critical `#8B261D` on `#FCECE9` (**7.65:1**), Warning `#7A4A0B` on `#FBF3DF` (**6.75:1**), Success `#1D5C34` on `#EAF5EE` (**7.14:1**).

---

## 4. Security Hardening & Submission Hygiene

- **HTTP security headers (`vercel.json`):** Enforces `Strict-Transport-Security` (`max-age=63072000; includeSubDomains; preload`, matched to the platform default observed on the live deployment so deploying cannot weaken it), `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-Permitted-Cross-Domain-Policies`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and a strict `Content-Security-Policy` without `'unsafe-inline'` or `data:`.
- **Runtime header status:** The live deployment currently serves the pre-hardening policy (`style-src 'self' 'unsafe-inline'`, `img-src 'self' data:`). Enforcement of the hardened policy in production is **unverified** until this branch is deployed; local verification uses Playwright response interception of the exact `vercel.json` value (`tests/e2e/a11y-perf.spec.ts`).
- **Runtime & domain boundary guards:** Adds a React `ErrorBoundary` fallback in `src/App.tsx`, domain input/numeric upper bounds (`MAX_QUANTITY`, `MAX_HOUR_VALUE`, `MAX_PROTECTION_WINDOW_HOURS`, `MAX_RESERVE_RULES`) paired with `Float64Array` demand accumulation, `planProcurement` finite/integer guards, strict ASCII integer UI validation, and `tests/unit/security-hardening.test.ts`.
- **Data & dependency posture:** Zero external API calls, telemetry, secrets, or real patient data in `src/`.
- **Local hygiene:** `resilia-kit/` and `RESILIA-Antigravity-Build-Kit.zip` remain excluded locally in `.git/info/exclude` and untracked in Git.
- **Branch state:** `hardening/final-submission` (based on `0aa24a1`) is verified locally and has not yet been pushed to `main` or deployed to Vercel production.
