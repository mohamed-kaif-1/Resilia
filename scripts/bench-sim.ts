import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { runScenarioSimulation } from '../src/domain/engine';
import {
  MAX_FACILITIES,
  MAX_HORIZON_HOURS,
  MAX_MEDICINES,
  type Facility,
  type Medicine,
  type ScenarioInput,
} from '../src/domain/types';
import { validateScenarioInput } from '../src/domain/validation';
import { BENCHMARK_CONFIG, createBenchmarkFixture } from '../src/fixtures/benchmarkFixture';

const WARMUP_RUNS = 3;
// 60 samples rather than 30: the p95 index moves from the 2nd-worst to the 4th-worst sample,
// so an unrelated OS/GC stall (a single 300-400 ms outlier has been observed on a loaded
// developer machine) no longer decides the gate. The 250 ms threshold itself is unchanged.
const BENCHMARK_RUNS = 60;
const E1_P95_THRESHOLD_MS = 250;

function getGitCommitSha(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function computeStats(samples: readonly number[]): {
  readonly min: number;
  readonly median: number;
  readonly p95: number;
  readonly max: number;
} {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const min = sorted[0]!;
  const max = sorted[n - 1]!;
  const median =
    n % 2 === 1
      ? sorted[Math.floor(n / 2)]!
      : roundMs((sorted[n / 2 - 1]! + sorted[n / 2]!) / 2);
  const p95Index = Math.min(n - 1, Math.max(0, Math.ceil(0.95 * n) - 1));
  const p95 = sorted[p95Index]!;
  return { min, median, p95, max };
}

function verifyBoundsRejections(baseScenario: ScenarioInput): void {
  const oversizedFacilities: Facility[] = Array.from(
    { length: MAX_FACILITIES + 1 },
    (_, idx) => ({
      facilityId: `OVER-FAC-${idx + 1}`,
      name: `Oversized Facility ${idx + 1}`,
      supportedStorageTypes: ['ambient'],
    }),
  );

  const oversizedMedicines: Medicine[] = Array.from(
    { length: MAX_MEDICINES + 1 },
    (_, idx) => ({
      medicineId: `OVER-MED-${idx + 1}`,
      name: `Oversized Medicine ${idx + 1}`,
      storageType: 'ambient',
      minShelfLifeAfterArrivalHours: 12,
    }),
  );

  const cases: Array<{ readonly label: string; readonly input: ScenarioInput }> = [
    {
      label: `facilities > MAX_FACILITIES (${MAX_FACILITIES + 1})`,
      input: {
        ...baseScenario,
        facilities: oversizedFacilities,
      },
    },
    {
      label: `medicines > MAX_MEDICINES (${MAX_MEDICINES + 1})`,
      input: {
        ...baseScenario,
        medicines: oversizedMedicines,
      },
    },
    {
      label: `horizonHours > MAX_HORIZON_HOURS (${MAX_HORIZON_HOURS + 1})`,
      input: {
        ...baseScenario,
        horizonHours: MAX_HORIZON_HOURS + 1,
      },
    },
  ];

  for (const testCase of cases) {
    const validation = validateScenarioInput(testCase.input);
    assert.equal(
      validation.valid,
      false,
      `Expected validateScenarioInput to reject ${testCase.label}`,
    );
    assert.ok(
      validation.issues.some((issue) => issue.code === 'BOUND_EXCEEDED'),
      `Expected BOUND_EXCEEDED issue for ${testCase.label}`,
    );
    assert.throws(
      () => runScenarioSimulation(testCase.input, 'accurate_stock'),
      /Invalid ScenarioInput/,
      `Expected runScenarioSimulation to throw for ${testCase.label}`,
    );
  }
}

function runE2Verification(fixture: ReturnType<typeof createBenchmarkFixture>): void {
  // E2: Cold first run (measured before any warmup or validation run)
  const coldStart = performance.now();
  const coldResult = runScenarioSimulation(
    fixture.scenario,
    'stale_overcount',
    fixture.options,
  );
  const coldFirstRunMs = roundMs(performance.now() - coldStart);
  console.log(`\n[E2] Cold first run: ${coldFirstRunMs} ms`);
  console.log(
    `[E2] Cold run summary: ledger-only unmet=${coldResult.resultsByPolicy['ledger-only'].metrics.unmetUnits}, ` +
      `always-confirm unmet=${coldResult.resultsByPolicy['always-confirm'].metrics.unmetUnits}, ` +
      `targeted-verification unmet=${coldResult.resultsByPolicy['targeted-verification'].metrics.unmetUnits}, ` +
      `conserved=${
        coldResult.resultsByPolicy['ledger-only'].metrics.conservationValid &&
        coldResult.resultsByPolicy['always-confirm'].metrics.conservationValid &&
        coldResult.resultsByPolicy['targeted-verification'].metrics.conservationValid
      }`,
  );

  // E2: Determinism & bounds verification
  const detRunA = runScenarioSimulation(fixture.scenario, 'stale_overcount', fixture.options);
  const detRunB = runScenarioSimulation(fixture.scenario, 'stale_overcount', fixture.options);
  assert.deepStrictEqual(detRunA, detRunB);
  verifyBoundsRejections(fixture.scenario);
  console.log('[E2] Determinism check (deepStrictEqual): PASSED');
  console.log(
    '[E2] Bounds rejection checks (> MAX_FACILITIES, > MAX_MEDICINES, > MAX_HORIZON_HOURS): PASSED',
  );
}

function main(): void {
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model ?? 'unknown';
  const cpuCores = cpus.length;
  const totalRamGiB = (os.totalmem() / (1024 * 1024 * 1024)).toFixed(2);
  const gitSha = getGitCommitSha();

  console.log('=== RESILIA Simulation Benchmark (E1 / E2) ===');
  console.log(`OS: ${os.platform()} ${os.release()} (${os.arch()})`);
  console.log(`CPU: ${cpuModel} (${cpuCores} logical cores)`);
  console.log(`RAM: ${totalRamGiB} GiB`);
  console.log(`Node: ${process.version}`);
  console.log(`Git SHA: ${gitSha}`);

  const fixture = createBenchmarkFixture();
  console.log(
    `Fixture: ${fixture.scenario.facilities.length} facilities, ${fixture.scenario.medicines.length} medicines, ` +
      `${fixture.scenario.horizonHours} hours (${BENCHMARK_CONFIG.horizonDays} days), ` +
      `${fixture.scenario.observedLots.length} lots, ${fixture.scenario.routes.length} routes, ` +
      `${fixture.scenario.dailyUsageHistory.length} daily history records, 3 policy replays`,
  );

  runE2Verification(fixture);

  // E1: Warmup + 60 warmed runs
  for (let w = 0; w < WARMUP_RUNS; w++) {
    runScenarioSimulation(fixture.scenario, 'stale_overcount', fixture.options);
  }

  const samplesMs: number[] = [];
  for (let i = 0; i < BENCHMARK_RUNS; i++) {
    const t0 = performance.now();
    runScenarioSimulation(fixture.scenario, 'stale_overcount', fixture.options);
    samplesMs.push(roundMs(performance.now() - t0));
  }

  const stats = computeStats(samplesMs);
  console.log(`\n[E1] Warmed benchmark (${BENCHMARK_RUNS} runs after ${WARMUP_RUNS} warmup runs):`);
  console.log(`[E1] Raw samples (ms): ${JSON.stringify(samplesMs)}`);
  console.log(
    `[E1] Summary (ms): min=${stats.min} | median=${stats.median} | p95=${stats.p95} | max=${stats.max} (threshold <= ${E1_P95_THRESHOLD_MS} ms)`,
  );

  if (stats.p95 > E1_P95_THRESHOLD_MS) {
    console.error(
      `[E1] FAILED: p95 (${stats.p95} ms) exceeds ${E1_P95_THRESHOLD_MS} ms threshold.`,
    );
    process.exit(1);
  }

  console.log(`[E1] PASSED: p95 (${stats.p95} ms) <= ${E1_P95_THRESHOLD_MS} ms.`);
}

main();
