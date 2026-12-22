import { Icon } from "@/components/ui/icon";
import type { NoiseResult } from "@/lib/fixtures/defend";

/** Whether the before and after intervals share any ground. */
export function intervalsOverlap(result: NoiseResult): boolean {
  return Math.min(result.afterHi, result.beforeHi) >= Math.max(result.afterLo, result.beforeLo);
}

/** Before/after interval chart, zoomed to the tenths around the two intervals so that an
 *  overlap (the "drop" sits inside run-to-run noise) is legible. */
export function IntervalCompare({ result }: { result: NoiseResult }) {
  const lowest = Math.min(result.afterLo, result.beforeLo);
  const highest = Math.max(result.afterHi, result.beforeHi);
  const D0 = Math.max(0, Math.floor((lowest - 0.05) * 10) / 10);
  const D1 = Math.min(1, Math.ceil((highest + 0.05) * 10) / 10);
  const x = (v: number) => ((v - D0) / (D1 - D0)) * 100;
  const overlaps = intervalsOverlap(result);
  const oLo = Math.max(result.afterLo, result.beforeLo);
  const oHi = Math.min(result.afterHi, result.beforeHi);

  return (
    <div className="ivl">
      <div className="ivl-row">
        <span className="ivl-label">Before</span>
        <span className="ivl-track">
          <span className="ivl-axis" />
          {overlaps && (
            <span
              className="ivl-overlap"
              style={{ left: `${x(oLo)}%`, width: `${x(oHi) - x(oLo)}%` }}
            />
          )}
          <span
            className="ivl-band ivl-band--before"
            style={{
              left: `${x(result.beforeLo)}%`,
              width: `${x(result.beforeHi) - x(result.beforeLo)}%`,
            }}
          />
          <span className="ivl-point ivl-point--before" style={{ left: `${x(result.before)}%` }} />
        </span>
        <span className="ivl-vals">
          {result.before.toFixed(2)}{" "}
          <span className="ivl-pt">
            [{result.beforeLo.toFixed(2)}–{result.beforeHi.toFixed(2)}]
          </span>
        </span>
      </div>
      <div className="ivl-row">
        <span className="ivl-label">After</span>
        <span className="ivl-track">
          <span className="ivl-axis" />
          {overlaps && (
            <span
              className="ivl-overlap"
              style={{ left: `${x(oLo)}%`, width: `${x(oHi) - x(oLo)}%` }}
            />
          )}
          <span
            className="ivl-band ivl-band--after"
            style={{
              left: `${x(result.afterLo)}%`,
              width: `${x(result.afterHi) - x(result.afterLo)}%`,
            }}
          />
          <span className="ivl-point ivl-point--after" style={{ left: `${x(result.after)}%` }} />
        </span>
        <span className="ivl-vals">
          {result.after.toFixed(2)}{" "}
          <span className="ivl-pt">
            [{result.afterLo.toFixed(2)}–{result.afterHi.toFixed(2)}]
          </span>
        </span>
      </div>
      <div className="ivl-scale">
        <span>{D0.toFixed(2)}</span>
        <span>{D1.toFixed(2)}</span>
      </div>
      <div className="ivl-foot">
        <Icon name="circle-alert" size={14} />{" "}
        {overlaps
          ? "The intervals overlap — the difference sits inside run-to-run noise."
          : "The intervals do not overlap — the difference is larger than run-to-run noise."}
      </div>
    </div>
  );
}
