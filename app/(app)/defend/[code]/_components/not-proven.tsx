import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { RecoveryCount } from "@/lib/fixtures/defend";

import { PROVEN_RULE, RecoveryCompare } from "./recovery-compare";

interface NotProvenResultProps {
  /** What the model looks for, as it reads after "your": "current location". */
  subject: string;
  /** Before any edit, and after the best tested one. Null when attempts were not counted. */
  before: RecoveryCount | null;
  after: RecoveryCount | null;
  children: React.ReactNode;
}

/** No tested edit was proven to work. Says what was counted, and never implies safety. */
export function NotProvenResult({ subject, before, after, children }: NotProvenResultProps) {
  const counted = before && after;
  return (
    <div className="result result--inconclusive">
      <span className="result-flag result-flag--inconclusive">
        <Icon name="circle-alert" size={14} /> Not proven
      </span>
      <h2 className="result-head">
        {counted
          ? "No tested edit made a clear enough difference"
          : "This older test has no count of attempts"}
      </h2>
      <p className="result-body">
        {counted ? (
          <>
            A different Claude model tried to find your {subject} before and after the best tested
            edit. {PROVEN_RULE} {after.found > 0 && <b>Your {subject} can still be found. </b>}
          </>
        ) : (
          "It does not show whether any of the tested edits work. "
        )}
        Treat this as no change, not a safe result.
      </p>
      {counted && <RecoveryCompare before={before} after={after} proven={false} />}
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
