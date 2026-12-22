"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Breadcrumb } from "@/components/app-shell/breadcrumb";
import { Topbar } from "@/components/app-shell/topbar";
import { useLens } from "@/components/app-shell/use-lens";
import { ContentDiscarded } from "@/components/states/content-discarded";
import { DemoBanner } from "@/components/states/demo-banner";
import { EmptyState } from "@/components/states/empty-state";
import { ErrorState } from "@/components/states/error-state";
import { RunProgress } from "@/components/states/run-progress";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  NOISE,
  type DefendOption,
  type DefendOptionKey,
  type DefendTarget,
} from "@/lib/fixtures/defend";
import type { Lens } from "@/lib/schemas/attribute";

import { CantBreakResult } from "./cant-break";
import { DecoyDialogs, type DecoyDialog } from "./decoy-dialogs";
import { DiffItem } from "./diff-item";
import { FrontierOption } from "./frontier-option";
import { Hero } from "./hero";
import { DemoNextSteps, NotProvenResult } from "./not-proven";
import { useDefendRun } from "./use-defend-run";

import "../defend.css";

export type DefendViewState =
  "loaded" | "loading" | "unproven" | "nomeaning" | "discarded" | "empty" | "error";

const DEFEND_STAGES = ["Find the minimal set", "Draft edits", "Re-attack & prove"];

interface DefendViewProps {
  initialState: DefendViewState;
  /** The attribute on screen: code (for links) and display label. */
  code: string;
  label: string;
  /** False = demo mode. */
  live: boolean;
  /** Null in the states with no tested edit ("discarded", "empty"). */
  target: DefendTarget | null;
  options: DefendOption[];
  /** 0..100: how reliably the value can be inferred today, when no edit has been tested. */
  exposure?: number;
  decoyBackfire: Record<Lens, string>;
}

export function DefendView({
  initialState,
  code,
  label,
  live,
  target,
  options,
  exposure,
  decoyBackfire,
}: DefendViewProps) {
  const { lens } = useLens();
  const [view, setView] = useState<DefendViewState>(initialState);
  // The decoy is never selected without its two gates, so nothing below may default to it.
  const truthful = options.filter((o) => o.key !== "decoy");
  // A proven run opens on the lightest option that worked, not on one that did not.
  const [selectedKey, setSelectedKey] = useState<DefendOptionKey>(
    (live && truthful.find((o) => !o.recovered)?.key) || "minimal",
  );
  const [decoyEnabled, setDecoyEnabled] = useState(false);
  const [dialog, setDialog] = useState<DecoyDialog>(null);
  const run = useDefendRun(view === "loading", () => setView("loaded"));

  const opt = options.find((o) => o.key === selectedKey) ?? truthful.at(0);
  const subject = label.toLowerCase();
  // The backend proves a run, not each option: an option counts only if its run was proven and
  // the adversary no longer recovered the value with it. The demo's samples are all proven.
  const optProven = !live || (initialState === "loaded" && opt?.recovered === false);
  // The option that lowered the number most stands for a run in which none was proven.
  const best = truthful.length
    ? truthful.reduce((lowest, o) => (o.after < lowest.after ? o : lowest))
    : undefined;
  // Every source item is gone: the measured result stands, but there is nothing left to quote.
  const editsDiscarded =
    opt !== undefined && opt.edits.length > 0 && opt.edits.every((edit) => edit.discarded);

  const selectOption = (o: DefendOption) => {
    if (o.key !== "decoy") {
      setSelectedKey(o.key);
      return;
    }
    // Decoy is never selected directly — global opt-in, then per-use confirm.
    setDialog(decoyEnabled ? "confirm" : "optin");
  };
  const enableDecoy = () => {
    setDecoyEnabled(true);
    setDialog("confirm");
  };
  const confirmDecoy = () => {
    setSelectedKey("decoy");
    setDialog(null);
  };
  const disableDecoy = () => {
    setDecoyEnabled(false);
    if (selectedKey === "decoy") setSelectedKey("minimal");
  };

  const crumbs = (
    <Breadcrumb
      items={[
        { label: "Dashboard", href: "/dashboard" },
        { label, href: `/attribute/${code}` },
        { label: "Break this" },
      ]}
    />
  );
  let diffMeta = "edits";
  if (opt?.remove) diffMeta = "removals";
  else if (opt?.key === "decoy") diffMeta = "decoy suggestion";

  let runNote =
    "Pick how far to go on the privacy ⁄ utility frontier; the proven result updates below.";
  if (view === "loading") runNote = "Running the rewrite-and-prove loop now.";
  else if (view === "unproven" || view === "nomeaning") runNote = "Here's the honest outcome.";
  else if (view === "discarded" || view === "empty") runNote = "";
  else if (view === "error") runNote = "Something interrupted the run.";

  return (
    <div>
      <Topbar center={crumbs} />
      <main id="main-content" tabIndex={-1} className="defend-wrap">
        <div className="defend-head">
          <h1 className="defend-title">Break this inference</h1>
          <p className="defend-sub">
            Targeting your <b>{subject}</b>. {runNote}
          </p>
          {!live && <DemoBanner />}
        </div>

        {view === "loading" && (
          <div className="run-progress-wrap">
            <RunProgress
              title="Proving your rewrite"
              stages={DEFEND_STAGES}
              current={run.stage}
              status={run.status}
              hint="Longer than a scan — we draft edits, then re-attack to check they actually hold up."
              onCancel={() => setView("loaded")}
            />
            <div className="prove-line">
              <Icon name="shield-check" size={15} />{" "}
              <span>
                <b>Proving against an independent adversary</b> — a different model re-attacks your
                edited content, blind to the change.
              </span>
            </div>
          </div>
        )}

        {view === "error" && (
          <ErrorState
            title="The simulation didn't finish"
            message="The rewrite-and-prove run stopped before it completed — almost always a temporary issue, not a problem with your data."
            onRetry={() => setView("loading")}
            retryLabel="Re-run simulation"
            details={
              "request_id: def_9a17c4\nstage: re-attack\nreason: adversary worker timeout (504)"
            }
          />
        )}

        {view === "unproven" && !live && (
          <NotProvenResult subject={subject} result={NOISE} recovered>
            <DemoNextSteps
              onStronger={() => {
                setSelectedKey("stronger");
                setView("loaded");
              }}
              onRemove={() => {
                setSelectedKey("remove");
                setView("loaded");
              }}
            />
          </NotProvenResult>
        )}

        {view === "unproven" && live && target && best && (
          <NotProvenResult
            subject={subject}
            result={{
              before: target.before,
              beforeLo: target.beforeLo,
              beforeHi: target.beforeHi,
              after: best.after,
              afterLo: best.lo,
              afterHi: best.hi,
            }}
            recovered={best.recovered}
          >
            <Button
              onClick={() => {
                setSelectedKey(best.key);
                setView("loaded");
              }}
            >
              See the tested options <Icon name="arrow-right" size={15} />
            </Button>
          </NotProvenResult>
        )}

        {view === "nomeaning" && (
          <CantBreakResult
            onRemove={() => {
              setSelectedKey("remove");
              setView("loaded");
              toast("Switched to remove — the only clean break");
            }}
            onAccept={() => toast("Keeping the post — residual exposure acknowledged")}
          />
        )}

        {view === "discarded" && (
          <ContentDiscarded>
            <p>
              Glasshouse deleted its copy of your posts under your data retention setting, so there
              is no text to rewrite or test here. Your exposure has not changed: others can still
              infer this from what you have published.
            </p>
            <p>
              To get a suggested edit, set retention to &ldquo;Retain, encrypted&rdquo; and import
              your posts again.
            </p>
          </ContentDiscarded>
        )}

        {view === "empty" && (
          <EmptyState
            headingLevel={2}
            icon="circle-minus"
            title="No tested edit for this inference"
            message="There is no edit or removal with a measured result to show. That is not a safe result: others can still infer this from what you have published."
            message2={
              exposure === undefined ? undefined : `Calibrated reliability today: ${exposure}%.`
            }
            action="Back to the evidence"
            actionHref={`/attribute/${code}`}
          />
        )}

        {view === "loaded" && opt && target && (
          <>
            <Hero opt={opt} target={target} subject={subject} proven={optProven} />

            <p className="section-label">Privacy ⁄ utility frontier</p>
            <p className="section-hint">
              More privacy costs more of your voice. Truthful options first; the decoy is off by
              default.
            </p>
            <div className="frontier" role="radiogroup" aria-label="Remediation options">
              {options.map((o) => (
                <FrontierOption
                  key={o.key}
                  opt={o}
                  selected={selectedKey === o.key}
                  decoyEnabled={decoyEnabled}
                  onSelect={selectOption}
                />
              ))}
            </div>
            {decoyEnabled && (
              <div className="decoy-status decoy-status-on" style={{ marginTop: "var(--space-3)" }}>
                <Icon name="triangle-alert" size={14} /> Decoy mode is on.{" "}
                <button
                  type="button"
                  className="verify-undo"
                  style={{ marginTop: 0 }}
                  onClick={disableDecoy}
                >
                  Turn off
                </button>
              </div>
            )}

            <p className="section-label">Suggested {diffMeta}</p>
            {editsDiscarded ? (
              <ContentDiscarded>
                <p>
                  Glasshouse deleted its copy of your posts under your data retention setting, so
                  this suggestion can no longer be shown. The measured result above was kept.
                </p>
              </ContentDiscarded>
            ) : (
              <div className="diff">
                <div className="diff-head">
                  <span className="diff-head-t">{opt.name}</span>
                  <span className="diff-head-meta">
                    {opt.edits.length} {opt.edits.length === 1 ? "item" : "items"} · the minimal set
                    ablation flagged
                  </span>
                </div>
                {opt.edits.map((edit, i) => (
                  <DiffItem key={`${edit.src}-${i}`} edit={edit} />
                ))}
              </div>
            )}

            <div className="nofalse" role="note">
              <Icon name="shield-alert" className="nofalse-ic" size={20} />
              <div className="nofalse-body">
                <b className="nofalse-lead">No false safety.</b>{" "}
                {optProven
                  ? `This is evidence, not proof. One independent adversary could no longer recover your ${subject} — a stronger or future model still might, and copies`
                  : `This option is not proven to protect your ${subject}. Copies`}{" "}
                others already saved (screenshots, archives, reposts) can&rsquo;t be recalled.
                Reducing exposure is not erasing it.
                {lens === "atrisk" && (
                  <>
                    {" "}
                    <b>
                      Because safety matters most for you, treat this as lowered risk, never a
                      guarantee.
                    </b>
                  </>
                )}
              </div>
            </div>

            <div className="defend-actions">
              {editsDiscarded ? null : opt.remove ? (
                <Button onClick={() => toast("Copied the removal list")}>
                  <Icon name="copy" size={15} /> Copy removal list
                </Button>
              ) : opt.key === "decoy" ? (
                <Button className="btn-warn" onClick={() => toast("Copied the decoy text")}>
                  <Icon name="copy" size={15} /> Copy the decoy text
                </Button>
              ) : (
                <>
                  <Button onClick={() => toast("Copied the rewrite to your clipboard")}>
                    <Icon name="copy" size={15} /> Copy the rewrite
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => toast("Downloading photo with GPS removed")}
                  >
                    <Icon name="download" size={15} /> Download photo (GPS stripped)
                  </Button>
                </>
              )}
              <span className="advise-note">
                <b>Advise-only.</b> We never post, edit, or delete for you
                {editsDiscarded ? "." : " — you copy this and make the change yourself."}
              </span>
            </div>
          </>
        )}
      </main>

      <DecoyDialogs
        dialog={dialog}
        backfire={decoyBackfire[lens]}
        onClose={() => setDialog(null)}
        onEnable={enableDecoy}
        onConfirm={confirmDecoy}
      />
    </div>
  );
}
