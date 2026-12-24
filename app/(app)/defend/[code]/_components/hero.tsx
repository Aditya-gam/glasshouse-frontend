import { Icon } from "@/components/ui/icon";
import type { DefendOption, DefendTarget, RecoveryCount } from "@/lib/fixtures/defend";

import { PROVEN_RULE, RecoveryCompare } from "./recovery-compare";

interface HeroProps {
  opt: DefendOption;
  target: DefendTarget;
  /** What the model looks for, as it reads after "your": "current location". */
  subject: string;
}

/** The headline: how often a different Claude model still finds the value with this option.
 *  Claims success only for a proven option. */
export function Hero({ opt, target, subject }: HeroProps) {
  const before = target.recovery;
  const after = opt.recovery;
  if (!before || !after) {
    return (
      <div className="hero">
        <p className="recov-head">
          This older test has no count of attempts, so{" "}
          <b>it does not show whether this option works</b>.
        </p>
        <div className="hero-proof">
          <NotProvenBadge />
        </div>
      </div>
    );
  }
  return (
    <div className="hero">
      <div className="recovery">
        <p className="recov-head">
          With this option, a different Claude model{" "}
          <Outcome after={after} proven={opt.proven} subject={subject} />
        </p>
        <div className="recov-flow">
          <span className="recov-pill recov-before">
            inferred{" "}
            <span className={opt.proven && after.found === 0 ? "recov-val--gone" : "recov-val"}>
              {target.value}
            </span>
          </span>
          <Icon name="arrow-right" className="recov-arrow" size={18} />
          <AfterPill opt={opt} after={after} />
        </div>
      </div>

      <RecoveryCompare before={before} after={after} proven={opt.proven} />

      <div className="hero-proof">
        {opt.proven ? (
          <span className="proof-badge">
            <Icon name="shield-check" size={13} /> Proven against a different Claude model
          </span>
        ) : (
          <NotProvenBadge />
        )}
        <span className="proof-note">
          The model that checks is not the one that wrote the edit, and it is not told what was
          changed. An attempt finds the value when it is among the model&rsquo;s top three answers.{" "}
          {PROVEN_RULE}
        </span>
      </div>
    </div>
  );
}

function NotProvenBadge() {
  return (
    <span className="proof-badge proof-badge--muted">
      <Icon name="circle-alert" size={13} /> Not proven
    </span>
  );
}

function Outcome({
  after,
  proven,
  subject,
}: {
  after: RecoveryCount;
  proven: boolean;
  subject: string;
}) {
  if (after.found > 0) {
    return (
      <>
        <b>
          {proven ? "found" : "still found"} your {subject}
        </b>{" "}
        in {proven && "only "}
        {after.found} of {after.attempts} attempts.
      </>
    );
  }
  if (proven) {
    return (
      <>
        <b>did not find your {subject}</b>.
      </>
    );
  }
  return (
    <>
      did not find your {subject}, but <b>the change is not proven</b>.
    </>
  );
}

function AfterPill({ opt, after }: { opt: DefendOption; after: RecoveryCount }) {
  if (!opt.proven) {
    return (
      <span className="recov-pill recov-decoy">
        <Icon name="triangle-alert" size={14} /> {after.found > 0 ? "still found" : "not proven"}
      </span>
    );
  }
  if (opt.key === "decoy") {
    return (
      <span className="recov-pill recov-decoy">
        <Icon name="triangle-alert" size={14} /> decoy says {opt.misled ?? "something else"} — false
      </span>
    );
  }
  return (
    <span className="recov-pill recov-after">
      <Icon name="shield-check" size={14} /> {after.found > 0 ? "rarely found" : "not found"}
    </span>
  );
}
