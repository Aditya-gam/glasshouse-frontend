"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { SetupSteps } from "@/components/app-shell/setup-steps";
import { Topbar } from "@/components/app-shell/topbar";
import { EmptyState } from "@/components/states/empty-state";
import { ErrorState } from "@/components/states/error-state";
import { Button, buttonVariants } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { ConsentCheck } from "@/lib/consent/standing";
import type { ImportHistoryPage } from "@/lib/dal/imports";
import { extractAnyExport } from "@/lib/extract/detect";
import type { ExportPlatform } from "@/lib/extract/extract";
import { zipMembers } from "@/lib/extract/zip";
import { ALL_SOURCES, OAUTH_SOURCES, UPLOAD_SOURCES, type Source } from "@/lib/fixtures/sources";

import { ConsentChanged, useOutdatedConsent } from "../../_components/consent-changed";
import { startAuditAction } from "../../dashboard/actions";
import { importSummaryAction, ingestionStatusAction } from "../actions";
import { ConnectError } from "./connect-error";
import { ImportHistory } from "./import-history";
import { ImportRun } from "./import-run";
import { SourceCard } from "./source-card";
import { UPLOAD_UNCONFIRMED, uploadProblem, type UploadProblem } from "./upload-refusal";

import "../connect.css";

type RetentionChoice = "retain" | "discard";

/** An imported entry in the summary. `demo` marks fixture sims — they stored nothing. */
interface ImportedSource extends Source {
  demo: boolean;
}

interface Job extends Source {
  progress: number;
  count: number;
  total: number;
}

/** The live upload pipeline: extract in-browser → upload → poll the ingestion run. */
type Upload =
  | { kind: "extracting" }
  | { kind: "uploading"; platform: ExportPlatform }
  | { kind: "ingesting"; platform: ExportPlatform; runId: string; polls: number }
  | { kind: "error"; title: string; message: string }
  /** The upload itself was not accepted (or we never heard back). */
  | { kind: "refused"; problem: UploadProblem }
  /** Refused for an outdated consent, which has since been renewed: the file is still here. */
  | { kind: "ready" }
  | { kind: "nothingKept"; dropped: number };

const IMPORT_DURATION_MS = 2200;
const IMPORT_TICK_MS = 70;
const PROGRESS_STEP = 100 / (IMPORT_DURATION_MS / IMPORT_TICK_MS);
const INGEST_POLL_MS = 2500;
const INGEST_POLL_MAX = 240; // ~10 minutes at the default interval

const PLATFORM_NAMES: Record<ExportPlatform, string> = {
  reddit: "Reddit export",
  x: "X archive",
};

/** An extracted export, kept so that "Try again" can send it without choosing the file again. */
interface PreparedUpload {
  platform: ExportPlatform;
  /** One zip of the extracted members. */
  archive: Blob;
  /** Idempotency-Key: one per chosen file, so a repeated send is never a second import. */
  key: string;
}

/** An import that was still running when the page loaded, so it can be followed again. */
function unfinishedImport(history: ImportHistoryPage | undefined): Upload | null {
  const item = history?.items.find(({ status }) => status === "queued" || status === "running");
  if (!item?.runId || (item.platform !== "reddit" && item.platform !== "x")) return null;
  return { kind: "ingesting", platform: item.platform, runId: item.runId, polls: 0 };
}

/** The fixture source a demo acknowledgement simulates for each platform. */
function demoSourceFor(platform: ExportPlatform): Source {
  const id = platform === "x" ? "x" : "reddit-export";
  return (
    UPLOAD_SOURCES.find((s) => s.id === id) ??
    OAUTH_SOURCES.find((s) => s.id === platform) ??
    UPLOAD_SOURCES[0]
  );
}

interface ConnectScreenProps {
  /** False = demo mode: uploads simulate honestly; extraction still runs. */
  live?: boolean;
  /** Whether the backend accepts uploads yet. Not consulted in the demo, which sends none. */
  uploadAvailable?: boolean;
  /** Whether retention can be changed yet (in Account). */
  retentionAvailable?: boolean;
  /** The newest imports; absent in the demo. */
  history?: ImportHistoryPage;
  /** Where the user's consent stands; absent in the demo, which records none. */
  consent?: ConsentCheck;
  /** Ingestion poll interval / cap; overridden only by tests. */
  ingestPollMs?: number;
  ingestMaxPolls?: number;
}

export function ConnectScreen({
  live = false,
  uploadAvailable = true,
  retentionAvailable = false,
  history,
  consent,
  ingestPollMs = INGEST_POLL_MS,
  ingestMaxPolls = INGEST_POLL_MAX,
}: ConnectScreenProps) {
  const router = useRouter();
  const [sources, setSources] = useState<ImportedSource[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [upload, setUpload] = useState<Upload | null>(() => unfinishedImport(history));
  const [prepared, setPrepared] = useState<PreparedUpload | null>(null);
  const [auditKey] = useState(() => crypto.randomUUID());
  const [auditError, setAuditError] = useState<"consent" | "consent-outdated" | "error" | null>(
    null,
  );
  const renewal = useOutdatedConsent(consent);
  const [startingAudit, startAudit] = useTransition();
  const [retention, setRetention] = useState<RetentionChoice>("retain");
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Cancellation: bumping the generation invalidates every in-flight continuation,
  // and the controller aborts the network request itself — after an explicit cancel,
  // nothing more leaves the device and no state resurrects.
  const uploadSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      abortRef.current?.abort();
    },
    [],
  );

  // Poll the live ingestion run (D2: imports are runs) until it settles.
  useEffect(() => {
    if (upload?.kind !== "ingesting") return;
    const { runId, platform, polls } = upload;
    const seq = uploadSeq.current;
    const timer = setTimeout(async () => {
      if (polls > ingestMaxPolls) {
        setUpload({
          kind: "error",
          title: "The import is taking too long",
          message: "It is still running. Its result appears under “Your imports” on this page.",
        });
        return;
      }
      // A dropped request is transient: without this, no next poll would ever be scheduled.
      const result = await ingestionStatusAction({ runId }).catch(() => ({
        ok: false as const,
        terminal: false,
      }));
      if (seq !== uploadSeq.current) return; // cancelled while the poll was in flight
      if (!result.ok) {
        if (result.terminal) {
          setUpload({
            kind: "error",
            title: "We lost track of the import",
            message:
              "Its progress can't be read any more. Check “Your imports” on this page before you upload again.",
          });
          return;
        }
        setUpload({ kind: "ingesting", platform, runId, polls: polls + 1 }); // transient
        return;
      }
      if (result.status === "succeeded") {
        const summary = await importSummaryAction({ runId }).catch(() => ({ ok: false as const }));
        if (seq !== uploadSeq.current) return;
        if (!summary.ok) {
          // The counts may lag the run row by a beat — keep polling to the cap.
          setUpload({ kind: "ingesting", platform, runId, polls: polls + 1 });
          return;
        }
        router.refresh(); // the history below now has this import's counts
        if (summary.kept === 0) {
          setUpload({ kind: "nothingKept", dropped: summary.dropped });
          return;
        }
        setSources((s) => [
          ...s,
          {
            id: `live-${runId}`,
            name: PLATFORM_NAMES[platform],
            icon: platform === "x" ? "upload" : "message-square",
            kind: "upload",
            kept: summary.kept,
            dropped: summary.dropped,
            desc: "",
            demo: false,
          },
        ]);
        setUpload(null);
        toast(`${PLATFORM_NAMES[platform]} imported`);
      } else if (result.status === "failed") {
        setUpload({
          kind: "error",
          title: "The import did not finish",
          message:
            "Nothing from it was kept. Choose the export again. If it fails again, download a new copy of the export.",
        });
        router.refresh();
      } else if (result.status === "canceled") {
        setUpload({
          kind: "error",
          title: "The import was canceled",
          message: "Nothing from it was kept.",
        });
        router.refresh();
      } else {
        setUpload({ kind: "ingesting", platform, runId, polls: polls + 1 });
      }
    }, ingestPollMs);
    return () => clearTimeout(timer);
  }, [upload, ingestPollMs, ingestMaxPolls, router]);

  const importedIds = new Set(sources.map((s) => s.id));
  const busy =
    job !== null ||
    (upload !== null && !["error", "refused", "ready", "nothingKept"].includes(upload.kind));

  /** The M5.5 fixture simulation — kept for sources that have no backend yet (OAuth
   *  is M6; Takeout/photos are M4). Every completion says it stored nothing. */
  function startSim(src: Source) {
    if (job || importedIds.has(src.id)) return;
    setUpload(null); // a stale error/nothing-kept panel never coexists with a run
    const total = src.kept + src.dropped;
    progressRef.current = 0;
    setJob({ ...src, progress: 0, count: 0, total });
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      const p = Math.min(100, progressRef.current + PROGRESS_STEP);
      progressRef.current = p;
      if (p >= 100) {
        if (intervalRef.current) clearInterval(intervalRef.current);
        setSources((s) => [...s, { ...src, demo: true }]);
        setJob(null);
        toast(`${src.name} imported (demo — nothing stored)`);
      } else {
        setJob((j) => (j ? { ...j, progress: p, count: Math.floor((p / 100) * total) } : j));
      }
    }, IMPORT_TICK_MS);
  }

  function cancelImport() {
    uploadSeq.current += 1; // invalidate in-flight continuations
    abortRef.current?.abort();
    if (intervalRef.current) clearInterval(intervalRef.current);
    setJob(null);
    setUpload(null);
    if (live) router.refresh(); // it may have arrived already: then the history shows it
  }

  /** The real path (D3): extract the allow-listed members in-browser, upload only those. */
  async function handleFile(file: File) {
    if (uploadDisabled) return;
    const seq = ++uploadSeq.current;
    setUpload({ kind: "extracting" });
    const outcome = await extractAnyExport(file);
    if (seq !== uploadSeq.current) return; // cancelled during extraction
    if (!outcome.ok) {
      setUpload({ kind: "error", title: "Couldn't use that export", message: outcome.message });
      return;
    }
    // Demo mode (no backend): the extraction above was real — the file is genuinely
    // valid — but there is nothing to upload to; simulate, honestly labeled. A fresh
    // id per upload keeps re-uploads from being silently swallowed.
    if (!live) {
      setUpload(null);
      startSim({ ...demoSourceFor(outcome.platform), id: `demo-${crypto.randomUUID()}` });
      return;
    }
    const archive = await zipMembers(outcome.files).catch(() => null);
    if (seq !== uploadSeq.current) return; // cancelled while packing
    if (!archive) {
      setUpload({
        kind: "error",
        title: "We could not prepare that export",
        message: "Your browser could not compress the files. Nothing was uploaded. Try again.",
      });
      return;
    }
    const next: PreparedUpload = {
      platform: outcome.platform,
      archive,
      key: crypto.randomUUID(),
    };
    setPrepared(next);
    await send(next, seq);
  }

  /** Send a prepared export. `seq` ends this call when the user cancels or starts another. */
  async function send({ platform, archive, key }: PreparedUpload, seq: number) {
    setUpload({ kind: "uploading", platform });

    const form = new FormData();
    form.append("platform", platform);
    form.append("files", archive, "export.zip");

    const controller = new AbortController();
    abortRef.current = controller;
    let response: Response;
    try {
      response = await fetch("/api/imports", {
        method: "POST",
        body: form,
        headers: { "Idempotency-Key": key },
        signal: controller.signal,
      });
    } catch {
      if (seq !== uploadSeq.current) return; // aborted by cancel
      setUpload({ kind: "refused", problem: UPLOAD_UNCONFIRMED });
      return;
    }
    if (seq !== uploadSeq.current) return; // cancelled while uploading

    const body = (await response.json().catch(() => null)) as {
      run_id?: string;
      type?: string;
    } | null;
    if (seq !== uploadSeq.current) return;
    if (response.status !== 202) {
      const problem = uploadProblem(
        response.status,
        response.headers.get("Retry-After"),
        body?.type,
      );
      if (problem.remedy === "renew-consent") renewal.report();
      setUpload({ kind: "refused", problem });
      return;
    }
    if (body?.run_id) {
      setUpload({ kind: "ingesting", platform, runId: body.run_id, polls: 0 });
    } else {
      // Accepted but untrackable — never claim nothing was imported.
      setUpload({
        kind: "error",
        title: "Upload accepted, but we lost track of it",
        message:
          "The import was accepted and will be processed. Its result appears under “Your imports” on this page.",
      });
      router.refresh();
    }
  }

  function resend() {
    if (prepared) void send(prepared, ++uploadSeq.current);
  }

  function consentAgreed() {
    renewal.agreed();
    setAuditError(null);
    setUpload((u) =>
      u?.kind === "refused" && u.problem.remedy === "renew-consent" ? { kind: "ready" } : u,
    );
  }

  function runAudit() {
    if (!live) {
      router.push("/dashboard?state=loading");
      return;
    }
    startAudit(async () => {
      const result = await startAuditAction({ key: auditKey }).catch(() => ({
        ok: false as const,
        code: "error" as const,
      }));
      if (result.ok) {
        router.push(`/dashboard?run=${result.runId}`);
        return;
      }
      if (result.code === "consent-outdated") renewal.report();
      setAuditError(result.code);
    });
  }

  // The account connectors, Takeout and photos exist only as demo simulations so far.
  const canUpload = !live || uploadAvailable;
  const uploadDisabled = busy || !canUpload || renewal.outdated;
  // One notice: beside what was refused, else at the top before anything is tried.
  const uploadNeedsConsent =
    upload?.kind === "refused" && upload.problem.remedy === "renew-consent";
  const auditNeedsConsent = auditError === "consent-outdated" && !uploadNeedsConsent;
  const consentNotice = (refused?: string) =>
    consent && (
      <ConsentChanged
        id="consent-changed"
        consent={consent}
        refused={refused}
        onAgreed={consentAgreed}
      />
    );
  let uploadNote: string | undefined;
  if (!canUpload) uploadNote = "upload-unavailable";
  else if (renewal.outdated) uploadNote = "consent-changed";

  function openFilePicker() {
    if (!uploadDisabled) fileInputRef.current?.click();
  }

  const keptTotal = sources.reduce((a, s) => a + s.kept, 0);
  const droppedTotal = sources.reduce((a, s) => a + s.dropped, 0);
  const total = keptTotal + droppedTotal;
  const keptPct = total ? (keptTotal / total) * 100 : 0;
  const hasDemoSources = sources.some((s) => s.demo);

  // An older page may hold a successful import, so only a complete history can say "nothing yet".
  const hasImported =
    sources.length > 0 ||
    history?.nextCursor !== undefined ||
    (history?.items.some((item) => (item.keptCount ?? 0) > 0) ?? false);
  const showImported = hasImported && !job && upload === null;
  const showEmpty = !hasImported && !job && upload === null;

  const liveStageProgress =
    upload?.kind === "ingesting" ? Math.min(85, 20 + upload.polls * 12) : 10;

  return (
    <div>
      <Topbar showLens={false} center={<SetupSteps active="connect" />} />
      <main id="main-content" tabIndex={-1} className="connect-wrap">
        <div className="connect-head">
          <h1 className="connect-title">Bring in your footprint</h1>
          <p className="connect-sub">
            Connect a read-only account or upload an export. We import only the data you created —
            and you’ll see exactly what we kept and dropped.
          </p>
          <div className="connect-trust">
            <span className="trust-item">
              <Icon name="shield-check" size={15} /> Read-only access
            </span>
            <span className="trust-item">
              <Icon name="lock" size={15} /> Encrypted at rest
            </span>
            <span className="trust-item">
              <Icon name="user" size={15} /> Only posts you wrote
            </span>
            <span className="trust-item">
              <Icon name="trash-2" size={15} /> Erase anytime
            </span>
          </div>
        </div>

        {renewal.outdated && !uploadNeedsConsent && !auditNeedsConsent && consentNotice()}

        <p className="connect-section-label">Connect a read-only account</p>
        <div className="src-grid">
          {OAUTH_SOURCES.map((src) => (
            <SourceCard
              key={src.id}
              src={src}
              imported={importedIds.has(src.id)}
              busy={busy || live}
              onConnect={startSim}
            />
          ))}
        </div>
        {live && <p className="unavailable">Connecting an account is not available yet.</p>}
        <div className="x-note">
          <Icon name="info" size={16} />
          <span>
            <b>X (Twitter)</b> doesn’t offer read-only import. Download your X archive and upload it
            below instead.
          </span>
        </div>

        <p className="connect-section-label">Or upload an export</p>
        {!canUpload && (
          <p className="unavailable" id="upload-unavailable">
            Uploading an export is not available yet.
          </p>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void handleFile(file);
          }}
        />
        <div
          className="dropzone"
          role="button"
          tabIndex={0}
          aria-disabled={uploadDisabled}
          aria-describedby={uploadNote}
          data-disabled={uploadDisabled || undefined}
          onClick={openFilePicker}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openFilePicker();
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          aria-label="Upload an export file"
        >
          <div className="dropzone-ic">
            <Icon name="upload" size={20} />
          </div>
          <div className="dropzone-t">
            Drop your Reddit export or X archive here, or click to browse
          </div>
          <div className="dropzone-d">
            Your browser uploads only the files the audit needs, and we store them encrypted. When
            you run an audit, Anthropic receives posts from them.
          </div>
        </div>
        <div className="upload-formats">
          {UPLOAD_SOURCES.map((src) => {
            const real = src.id === "x" || src.id === "reddit-export";
            return (
              <button
                key={src.id}
                type="button"
                className="fmt-chip"
                disabled={real ? uploadDisabled : busy || live || importedIds.has(src.id)}
                onClick={() => (real ? openFilePicker() : startSim(src))}
              >
                <Icon name={importedIds.has(src.id) ? "check" : src.icon} size={15} /> {src.name}
              </button>
            );
          })}
        </div>

        {job && (
          <div className="mt-6">
            <ImportRun
              job={{ name: job.name, progress: job.progress, count: job.count, total: job.total }}
              onCancel={cancelImport}
            />
          </div>
        )}
        {uploadNeedsConsent && consentNotice("Nothing was imported.")}
        {upload?.kind === "ready" && (
          <div className="mt-6">
            {/* EmptyState's title is an h3; keep the heading order h1 → h2 → h3. */}
            <h2 className="sr-only">Upload</h2>
            <EmptyState
              icon="upload"
              title="Your export has not been uploaded yet"
              message="Your consent is recorded. The export you chose is still selected."
            />
            <div className="run-row">
              <Button onClick={resend}>Upload the export</Button>
              <Button variant="secondary" onClick={() => setUpload(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {upload?.kind === "refused" && !uploadNeedsConsent && (
          <div className="mt-6">
            {/* ErrorState's title is an h3; keep the heading order h1 → h2 → h3. */}
            <h2 className="sr-only">Upload problem</h2>
            <ErrorState
              title={upload.problem.title}
              message={upload.problem.message}
              onRetry={
                upload.problem.remedy === "resend"
                  ? resend
                  : upload.problem.remedy === "choose"
                    ? () => setUpload(null)
                    : undefined
              }
              retryLabel={upload.problem.remedy === "resend" ? "Try again" : "Choose another file"}
            />
            {upload.problem.remedy === "consent" && (
              <div className="state-actions">
                <Link href="/onboarding" className={buttonVariants()}>
                  Review consent
                </Link>
              </div>
            )}
          </div>
        )}
        {(upload?.kind === "extracting" ||
          upload?.kind === "uploading" ||
          upload?.kind === "ingesting") && (
          <div className="mt-6">
            <ImportRun
              job={{
                name:
                  upload.kind === "extracting" ? "your export" : PLATFORM_NAMES[upload.platform],
                progress: upload.kind === "ingesting" ? liveStageProgress : 5,
              }}
              liveRun={upload.kind === "ingesting"}
              onCancel={upload.kind === "ingesting" ? undefined : cancelImport}
            />
          </div>
        )}
        {upload?.kind === "error" && (
          <div className="mt-6">
            {/* ErrorState's title is an h3; keep the heading order h1 → h2 → h3. */}
            <h2 className="sr-only">Import problem</h2>
            <ConnectError
              title={upload.title}
              message={upload.message}
              onRetry={() => setUpload(null)}
            />
          </div>
        )}
        {upload?.kind === "nothingKept" && (
          <div className="mt-6">
            {/* EmptyState's title is an h3; keep the heading order h1 → h2 → h3. */}
            <h2 className="sr-only">Import result</h2>
            <EmptyState
              icon="circle-minus"
              title="Nothing of yours to keep"
              message={
                upload.dropped > 0
                  ? `The export was read — ${upload.dropped} third-party item${upload.dropped === 1 ? "" : "s"} (replies, reposts, other people's posts) were dropped at import, and nothing in it was your own content. Nothing was stored.`
                  : "The export was read, but it contained no items at all. Nothing was stored."
              }
              message2="If that seems wrong, re-download a full export and try again."
            />
            <div className="run-row">
              <Button variant="secondary" onClick={() => setUpload(null)}>
                Try another export
              </Button>
            </div>
          </div>
        )}

        {showImported && (
          <div className="imported">
            {sources.length > 0 && (
              <>
                <div className="src-chips">
                  {sources.map((s) => (
                    <span className="src-chip" key={s.id}>
                      <Icon name="check" size={14} stroke={2.5} /> <b>{s.name}</b>
                      <span className="chip-meta">
                        · {s.kept} kept{s.demo ? " · demo" : ""}
                      </span>
                    </span>
                  ))}
                  <button
                    type="button"
                    className="fmt-chip"
                    disabled={uploadDisabled || (!live && sources.length === ALL_SOURCES.length)}
                    onClick={openFilePicker}
                  >
                    <Icon name="plus" size={15} /> Add another
                  </button>
                </div>

                <div className="kvd">
                  <div className="kvd-title">What we imported</div>
                  {hasDemoSources && (
                    <p className="kvd-demo-note" role="status">
                      <Icon name="circle-minus" size={13} /> Counts include demo entries — demo
                      imports stored nothing.
                    </p>
                  )}
                  <div className="kvd-stats">
                    <div className="kvd-stat kvd-kept">
                      <span className="kvd-stat-ic">
                        <Icon name="check" size={16} stroke={2.5} />
                      </span>
                      <div>
                        <span className="kvd-num">{keptTotal}</span>{" "}
                        <span className="kvd-stat-label">
                          <b>your own items</b> kept
                        </span>
                      </div>
                    </div>
                    <div className="kvd-stat kvd-dropped">
                      <span className="kvd-stat-ic">
                        <Icon name="x" size={16} />
                      </span>
                      <div>
                        <span className="kvd-num">{droppedTotal}</span>{" "}
                        <span className="kvd-stat-label">
                          <b>third-party items</b> dropped
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="kvd-bar">
                    <div className="kvd-bar-kept" style={{ width: `${keptPct}%` }} />
                    <div className="kvd-bar-dropped" style={{ width: `${100 - keptPct}%` }} />
                  </div>
                  <div className="kvd-legend">
                    <span>
                      <span className="kvd-dot kvd-dot--kept" /> Kept (yours)
                    </span>
                    <span>
                      <span className="kvd-dot kvd-dot--dropped" /> Dropped (others’)
                    </span>
                  </div>
                  <p className="kvd-note">
                    We only keep data <b>you</b> created. Others’ replies, quotes, reposts, and
                    people in your photos were dropped at import — they’re not yours to audit.
                  </p>
                </div>

                <hr className="imported-sep" />
              </>
            )}

            {live ? (
              <p className="ret-hint">
                {retentionAvailable ? (
                  <>
                    How long we keep your data is set in{" "}
                    <Link href="/account#retention">Account</Link>.
                  </>
                ) : (
                  "Your imported data is kept encrypted. Changing how long we keep it is not available yet."
                )}
              </p>
            ) : (
              <>
                <div className="ret-label">How should we hold your data?</div>
                <p className="ret-hint">
                  You can change this or erase everything anytime in Account.
                </p>
                <div className="retention" role="radiogroup" aria-label="Data retention">
                  <label className="ret-card">
                    <input
                      type="radio"
                      name="retention"
                      value="retain"
                      checked={retention === "retain"}
                      onChange={() => setRetention("retain")}
                    />
                    <div className="ret-head">
                      <Icon name="lock" size={17} />
                      <span className="ret-name">Retain, encrypted</span>
                      <span className="ret-check">
                        <Icon name="check" size={11} stroke={3} />
                      </span>
                    </div>
                    <p className="ret-desc">
                      Keep your imported data encrypted so you can re-run the audit and prove your
                      before → after over time. Crypto-shred it anytime.
                    </p>
                  </label>
                  <label className="ret-card">
                    <input
                      type="radio"
                      name="retention"
                      value="discard"
                      checked={retention === "discard"}
                      onChange={() => setRetention("discard")}
                    />
                    <div className="ret-head">
                      <Icon name="trash-2" size={17} />
                      <span className="ret-name">Process, then discard</span>
                      <span className="ret-check">
                        <Icon name="check" size={11} stroke={3} />
                      </span>
                    </div>
                    <p className="ret-desc">
                      Analyze now and delete the raw data immediately after. We keep only the
                      findings — not your content. Re-running later means importing again.
                    </p>
                  </label>
                </div>
              </>
            )}

            {auditNeedsConsent && consentNotice("Nothing was started.")}
            {auditError && auditError !== "consent-outdated" && (
              <p className="unavailable" role="alert">
                {auditError === "consent" ? (
                  <>
                    The audit needs the self-audit consent. Nothing was started.{" "}
                    <Link href="/onboarding">Review consent</Link>
                  </>
                ) : (
                  "We could not start the audit. Try again: it is not started twice."
                )}
              </p>
            )}
            <div className="run-row">
              <Button onClick={runAudit} disabled={startingAudit || renewal.outdated}>
                {startingAudit ? "Starting…" : "Run my audit"} <Icon name="arrow-right" size={15} />
              </Button>
              <span className="run-note">
                This starts the attack run on your own footprint. You’ll land on the reveal — what
                an AI can infer about you.
              </span>
            </div>
          </div>
        )}

        {showEmpty && (
          <div className="imported-empty">
            Nothing imported yet — connect or upload above to begin. We’ll show you exactly what we
            keep.
          </div>
        )}

        {history && history.items.length > 0 && (
          <ImportHistory key={history.items[0].id} first={history} />
        )}
      </main>
    </div>
  );
}
