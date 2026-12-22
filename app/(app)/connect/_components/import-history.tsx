"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import type { ImportHistoryPage, ImportInfo } from "@/lib/dal/imports";

import { importHistoryAction } from "../actions";

const PLATFORMS: Record<string, string> = { reddit: "Reddit export", x: "X archive" };

function outcome({ status, keptCount, droppedCount }: ImportInfo): string {
  if (status === "succeeded") return `${keptCount ?? 0} kept · ${droppedCount ?? 0} dropped`;
  if (status === "failed") return "Failed, nothing kept";
  if (status === "canceled") return "Canceled, nothing kept";
  return "In progress";
}

function day(iso: string): string {
  // UTC, so the server and the browser render the same date.
  const format = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return format.format(new Date(iso));
}

/** Past imports, newest first. Key it by the newest import: a new one shifts every page. */
export function ImportHistory({ first }: { first: ImportHistoryPage }) {
  const [older, setOlder] = useState<ImportInfo[]>([]);
  const [cursor, setCursor] = useState(first.nextCursor);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  const showMore = () =>
    startTransition(async () => {
      const result = await importHistoryAction({ cursor }).catch(() => ({ ok: false as const }));
      setFailed(!result.ok);
      if (!result.ok) return;
      setOlder((items) => [...items, ...result.page.items]);
      setCursor(result.page.nextCursor);
    });

  return (
    <section className="history" aria-labelledby="history-title">
      <h2 className="connect-section-label" id="history-title">
        Your imports
      </h2>
      <ul className="history-list">
        {[...first.items, ...older].map((item) => (
          <li className="history-row" key={item.id}>
            <span className="history-name">{PLATFORMS[item.platform ?? ""] ?? "Import"}</span>
            <span>{outcome(item)}</span>
            {item.createdAt && <span className="history-day">{day(item.createdAt)}</span>}
          </li>
        ))}
      </ul>
      {failed && (
        <p className="unavailable" role="status">
          We could not load older imports. Try again.
        </p>
      )}
      {cursor && (
        <Button variant="secondary" size="sm" disabled={pending} onClick={showMore}>
          {pending ? "Loading…" : "Show older"}
        </Button>
      )}
    </section>
  );
}
