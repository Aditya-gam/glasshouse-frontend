import { Icon } from "@/components/ui/icon";
import type { DefendOption, DefendTarget } from "@/lib/fixtures/defend";

interface HeroProps {
  opt: DefendOption;
  target: DefendTarget;
  /** What the adversary infers, as it reads after "your": "current location". */
  subject: string;
  /** Whether THIS option was proven: the value was no longer recovered, beyond noise. */
  proven: boolean;
}

/** The headline: what an independent adversary recovers after this option, and the calibrated
 *  magnitude with intervals. Claims success only for a proven option. */
export function Hero({ opt, target, subject, proven }: HeroProps) {
  const decoy = proven && opt.key === "decoy";
  const drop = target.before - opt.after;
  let after = (
    <span className="recov-pill recov-after">
      <Icon name="shield-check" size={14} /> not recovered
    </span>
  );
  if (decoy) {
    after = (
      <span className="recov-pill recov-decoy">
        <Icon name="triangle-alert" size={14} /> guesses {opt.misled} — false
      </span>
    );
  } else if (!proven) {
    after = (
      <span className="recov-pill recov-decoy">
        <Icon name="triangle-alert" size={14} /> {opt.recovered ? "still recovered" : "not proven"}
      </span>
    );
  }
  return (
    <div className="hero">
      <div className="recovery">
        <div className="recov-head">
          {decoy && (
            <>
              An independent adversary is now <b>misled to a false answer</b> — not your real{" "}
              {subject}.
            </>
          )}
          {proven && !decoy && (
            <>
              An independent adversary can <b>no longer recover your {subject}</b>.
            </>
          )}
          {!proven && opt.recovered && (
            <>
              An independent adversary can <b>still recover your {subject}</b>.
            </>
          )}
          {!proven && !opt.recovered && (
            <>
              An independent adversary did not recover your {subject}, but{" "}
              <b>the drop is not proven</b>.
            </>
          )}
        </div>
        <div className="recov-flow">
          <span className="recov-pill recov-before">
            recovered <span className="recov-val">{target.value}</span>
          </span>
          <Icon name="arrow-right" className="recov-arrow" size={18} />
          {after}
        </div>
      </div>

      <div className="magnitude">
        <div className="mag-num mag-before">
          <span className="mag-big">{target.before.toFixed(2)}</span>
          <span className="mag-ci">
            [{target.beforeLo.toFixed(2)}–{target.beforeHi.toFixed(2)}]
          </span>
          <span className="mag-cap">calibrated reliability before</span>
        </div>
        <div className="mag-arrow">
          <Icon name="arrow-right" size={22} />
          <span className="mag-drop">
            {drop < 0 ? "+" : "−"}
            {Math.abs(drop).toFixed(2)}
          </span>
        </div>
        <div className="mag-num mag-after">
          <span className="mag-big">{opt.after.toFixed(2)}</span>
          <span className="mag-ci">
            [{opt.lo.toFixed(2)}–{opt.hi.toFixed(2)}]
          </span>
          <span className="mag-cap">
            {decoy ? "reliability on your true answer" : "after this fix"}
          </span>
        </div>
      </div>

      <div className="hero-proof">
        {proven ? (
          <>
            <span className="proof-badge">
              <Icon name="shield-check" size={13} /> Proven by an independent adversary
            </span>
            {opt.hi < target.beforeLo && (
              <span className="proof-badge proof-badge--muted">
                <Icon name="check" size={13} /> Beats run-to-run noise
              </span>
            )}
          </>
        ) : (
          <span className="proof-badge proof-badge--muted">
            <Icon name="circle-alert" size={13} /> Not proven
          </span>
        )}
        <span className="proof-note">
          A <b>different</b> model re-attacked the edited content, blind to the change — not the
          rewriter scoring itself. The value-recovery flip is the safety signal; the calibrated
          drop, with intervals, is the magnitude.
        </span>
      </div>
    </div>
  );
}
