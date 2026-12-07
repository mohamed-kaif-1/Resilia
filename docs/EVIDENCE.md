# RESILIA — Verification & Adjudication Evidence

**UI Redesign Status:** Seven-page Warm Ivory interface (`Overview`, `Forecasts`, `Inventory`, `Verification`, `Transfers`, `Procurement`, `Policy Comparison`) connected to the pure TypeScript domain engine (`src/domain/*.ts`), integrated with RESILIA brand assets and `vercel.json` HTTP security headers.  
**Release Status:** Deployed live at `https://resilia-health.vercel.app/` from public GitHub `main` (`https://github.com/mohamed-kaif-1/Resilia.git`).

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
| **Shared shell, routing & state** | `src/state/router.ts`, `src/state/SimulationContext.tsx`, `src/state/simulationStore.ts`, `src/components/shell/AppShell.tsx` | `tests/unit/ui-state.test.ts`, `tests/e2e/dashboard.spec.ts`, `tests/e2e/a11y-perf.spec.ts` |
| **Page 1: Overview (case-first)** | `src/pages/OverviewPage.tsx`, `src/utils/presentation.ts` | `tests/unit/ui-state.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 2: Forecasts (chart-first)** | `src/domain/forecast.ts`, `src/domain/projection.ts`, `src/pages/ForecastsPage.tsx` | `tests/unit/forecast.test.ts`, `tests/unit/projection.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 3: Inventory (medicine workspace)** | `src/domain/inventory.ts`, `src/domain/projection.ts`, `src/pages/InventoryPage.tsx` | `tests/unit/inventory.test.ts`, `tests/unit/invariants.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 4: Verification (before & after)** | `src/domain/verification.ts`, `src/pages/VerificationPage.tsx` | `tests/unit/verification.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 5: Transfers (expandable routes)** | `src/domain/eligibility.ts`, `src/domain/reserve.ts`, `src/domain/allocation.ts`, `src/pages/TransfersPage.tsx` | `tests/unit/eligibility.test.ts`, `tests/unit/reserve.test.ts`, `tests/unit/allocation.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 6: Procurement (timing-first)** | `src/domain/procurement.ts`, `src/pages/ProcurementPage.tsx` | `tests/unit/procurement.test.ts`, `tests/e2e/dashboard.spec.ts` |
| **Page 7: Policy Comparison** | `src/domain/policies.ts`, `src/domain/engine.ts`, `src/pages/PolicyComparisonPage.tsx` | `tests/unit/policies.test.ts`, `tests/e2e/dashboard.spec.ts` |

---

## 3. Verified Quality Gates

### Build, Typecheck, Lint & Coverage (`npm run verify`)
- `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`): 0 errors.
- `npm run lint` (`eslint .`): 0 errors, 0 warnings.
- `npm run test:coverage`: 14 test files passed, **69 / 69 tests passed**, 0 skipped/todo; 100% line and branch coverage across all 5 T1 critical modules (`allocation.ts`, `eligibility.ts`, `procurement.ts`, `reserve.ts`, `verification.ts`; `src/domain/*.ts` overall `95.28%` stmts, `87.45%` branches, `98.81%` funcs, `95.14%` lines).
- `npm run build` & `npm run check:bundle`: 44 modules built; initial JS `108.80 KiB` gzip (`<= 500 KiB` budget), CSS `3.30 KiB` gzip.
- `npm run bench`: E1 warmed `p95 = 128.878 ms <= 250 ms` on the 20-facility / 10-medicine / 336h / 3-policy fixture; E2 cold run (`295.327 ms`), `deepStrictEqual` determinism, and `BOUND_EXCEEDED` checks passed.

### Accessibility, Responsive Widths & End-to-End Browser Verification (`npm run test:e2e`)
- **11 / 11** Playwright Chromium tests passed with zero uncaught `pageerror`s and zero `console.error`s:
  - Cross-page state persistence, browser Back/Forward, direct hash-route loading, scenario switching, Reset, brand asset loading, and `RESILIA home` keyboard navigation.
  - Before-and-after verification snapshot stability, live count/hour validation, and outdated-result flagging when editing inputs without recalculating.
  - Inventory search, empty states, batch details, and direct link from outdated stock to Verification.
  - Expandable disclosures across Forecasts, Inventory, Transfers, Procurement, and Policy Comparison (including `Trade-off` classification).
  - `@axe-core/playwright` (`0` violations across **all severities**: minor, moderate, serious, critical) and zero horizontal overflow (`scrollWidth <= innerWidth`) across all 7 pages at **`1366x900`**, **`768x1024`**, **`640x450`**, and **`320x640`** (reflow), plus `0px` horizontal overflow checked under `200%` CSS zoom (`style.zoom = 2` on `1280x800`).
  - Mobile navigation drawer Tab/Shift+Tab focus trap, background `inert`, `Escape` focus return, and keyboard-only navigation with visible `:focus-visible` outlines (`#25221E` on `#FAF8F3` = 14.92:1 contrast).
  - `E3` cold-cache local usability median **`290.56 ms <= 2000 ms`** across 5 fresh browser contexts.

### Contrast Verification (WCAG 2.1)
- `#25221E` on `#FAF8F3`: **14.92:1** (`#25221E` on `#F0EBE3`: **13.34:1**)
- `#625B52` on `#FAF8F3`: **6.31:1** (`#625B52` on `#F0EBE3`: **5.64:1**)
- `#FFFFFF` on `#6B442B`: **8.44:1**
- Status pairs: Critical `#8B261D` on `#FCECE9` (**7.65:1**), Warning `#7A4A0B` on `#FBF3DF` (**6.75:1**), Success `#1D5C34` on `#EAF5EE` (**7.14:1**).

---

## 4. Security & Submission Hygiene

- Zero external API calls, telemetry, secrets, or real patient data in `src/`. `npm audit` and `npm audit --omit=dev` both reported 0 known vulnerabilities.
- `resilia-kit/` and `RESILIA-Antigravity-Build-Kit.zip` remain excluded locally in `.git/info/exclude` and untracked in Git.
- Public repository verified on GitHub (`visibility: public`, `1` branch `main`, `< 1 MB` total tracked tree).
