import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { NoiseResult } from "@/lib/fixtures/defend";

import { IntervalCompare, intervalsOverlap } from "./interval-compare";

interface NotProvenResultProps {
  /** What the adversary infers, as it reads after "your": "current location". */
  subject: string;
  /** Before, and after the best tested edit. */
  result: NoiseResult;
  /** Whether the adversary still recovered the value after that edit. */
  recovered: boolean;
  children: React.ReactNode;
}

/** No tested edit was proven to work. Says what was measured, and never implies safety. */
export function NotProvenResult({ subject, result, recovered, children }: NotProvenResultProps) {
  // A drop can be real and still not be enough: the value was recovered anyway.
  const withinNoise = intervalsOverlap(result);
  return (
    <div className="result result--inconclusive">
      <span className="result-flag result-flag--inconclusive">
        <Icon name="circle-alert" size={14} /> Not proven —{" "}
        {withinNoise ? "within noise" : "still recovered"}
      </span>
      <h2 className="result-head">
        {withinNoise ? <>We couldn&rsquo;t prove a real drop</> : "No tested edit was enough"}
      </h2>
      <p className="result-body">
        {withinNoise ? (
          <>
            The best tested edit did not move the number beyond what we&rsquo;d see just from
            re-running the same attack. We won&rsquo;t call that a win.
          </>
        ) : (
          "The best tested edit moved the number beyond run-to-run noise."
        )}{" "}
        {recovered && <b>Your {subject} is still recoverable. </b>}
        {withinNoise ? "Treat this as no change, not a safe result." : "This is not a safe result."}
      </p>
      <IntervalCompare result={result} />
      <div className="result-next">
        <div className="result-next-label">Honest next steps</div>
        <div className="result-next-row">{children}</div>
      </div>
    </div>
  );
}

/** The demo's two ways on from here; its sample options are all proven. */
export function DemoNextSteps({
  onStronger,
  onRemove,
}: {
  onStronger: () => void;
  onRemove: () => void;
}) {
  return (
    <>
      <Button onClick={onStronger}>
        Try a stronger edit <Icon name="arrow-right" size={15} />
      </Button>
      <Button variant="secondary" onClick={onRemove}>
        <Icon name="trash-2" size={15} /> Remove the post instead
      </Button>
    </>
  );
}
