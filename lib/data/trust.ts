import "server-only";

import { isDemoMode } from "@/lib/dal/backend";
import { getBenchmark } from "@/lib/dal/eval";
import { BENCH, CALIB, type BenchRow, type CalibPoint } from "@/lib/fixtures/trust";

export interface TrustBenchmark {
  bench: BenchRow[];
  calib: CalibPoint[];
  /** True when the numbers came from the eval endpoint; false = demo mode. */
  live: boolean;
}

/**
 * The trust screen's benchmark (`GET /v1/eval/calibration`), or illustrative numbers in demo
 * mode. A LIVE EMPTY result is real ("no benchmark run yet") and gets the empty state. A
 * backend error throws: made-up accuracy figures must never stand in for measured ones.
 */
export async function getTrustBenchmark(): Promise<TrustBenchmark> {
  if (isDemoMode()) return { bench: BENCH, calib: CALIB, live: false };
  return { ...(await getBenchmark()), live: true };
}
