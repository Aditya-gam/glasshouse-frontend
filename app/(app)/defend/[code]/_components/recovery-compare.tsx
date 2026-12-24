import { Icon } from "@/components/ui/icon";
import type { RecoveryCount } from "@/lib/fixtures/defend";

/** The rule behind every "proven" on this screen, as the user reads it. The backend applies it. */
export const PROVEN_RULE =
  "“Proven” means at least 4 of 5 attempts found the value before the edit and at most 1 of 5 after.";

interface RecoveryCompareProps {
  before: RecoveryCount;
  after: RecoveryCount;
  proven: boolean;
}

/** How many attempts found the value, before and after. Only a proven change gets the accent. */
export function RecoveryCompare({ before, after, proven }: RecoveryCompareProps) {
  return (
    <div className="counts">
      <p className="counts-lead">Attempts that found it</p>
      <div className="counts-row">
        <div className="count">
          <span className="count-big">
            {before.found} of {before.attempts}
          </span>
          <span className="count-cap">before</span>
        </div>
        <Icon name="arrow-right" className="counts-arrow" size={22} />
        <div className={proven ? "count count--proven" : "count"}>
          <span className="count-big">
            {after.found} of {after.attempts}
          </span>
          <span className="count-cap">after</span>
        </div>
      </div>
    </div>
  );
}
