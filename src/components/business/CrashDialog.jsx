"use client";

// Speed up a business whose done-by date is at risk (crashing): the items
// to rush, cheapest hour saved first, what it costs, and the dates and
// chance before and after. "Use these times" saves the rushed estimates.

import React, { useMemo, useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import { ActionButton } from "@/components/business/businessUi";
import { HelpTip } from "@/components/business/IdeaTasks";
import { crashPlan, formatHours } from "@/lib/business/engine";
import { shortDate } from "@/lib/business/dates";

const pct = (chance) => (chance == null ? "–" : chance > 0.995 ? ">99%" : chance < 0.005 ? "<1%" : `${Math.round(chance * 100)}%`);

function money(value, currency) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${Math.round(value)} ${currency}`;
  }
}

function Outcome({ label, value }) {
  return (
    <div className="flex-1 min-w-[8rem] px-3 py-2 rounded-lg border border-edge bg-surface-2">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="text-sm text-fg tabular-nums">
        Done <span className="font-semibold">{shortDate(value?.finishDay)}</span>
      </div>
      <div className="text-xs text-fg-muted tabular-nums">90% {shortDate(value?.finish90Day)}</div>
      <div className="text-sm font-semibold tabular-nums text-fg">{pct(value?.chance)} by the date</div>
    </div>
  );
}

export default function CrashDialog({ business, input, onApply, onClose }) {
  const [busy, setBusy] = useState(false);
  const result = useMemo(() => (business && input ? crashPlan(input, business.id) : null), [business, input]);
  const currency = business?.currency || "EUR";

  const apply = async () => {
    setBusy(true);
    const ok = await onApply(result.estimates);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <ModalShell
      open={Boolean(business && result)}
      onClose={onClose}
      bodyClassName="px-5 py-4"
      title={business ? `Speed up ${business.name}` : ""}
      headerRight={
        <HelpTip>
          Crashing: rush the items where an hour saved costs least, one hour at a time, until the 90% date fits the done-by date. Only
          items that move the end are rushed. Set &quot;Rush&quot; on a work item (fastest hours, extra cost); without it, its best case
          counts as the fastest at an unknown cost, tried last.
        </HelpTip>
      }
      footer={
        result?.steps.length ? (
          <div className="flex items-center justify-end gap-2">
            <ActionButton tone="ghost" onClick={onClose} disabled={busy}>
              Close
            </ActionButton>
            <ActionButton tone="primary" onClick={apply} busy={busy}>
              Use these times
            </ActionButton>
          </div>
        ) : null
      }
    >
      {result ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Outcome label="Now" value={result.before} />
            <Outcome label={result.steps.length ? "Rushed" : "Rushed (nothing to rush)"} value={result.after} />
          </div>
          {result.steps.length ? (
            <>
              <ul className="space-y-1.5">
                {result.steps.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-edge bg-surface-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-fg">{s.title}</span>
                    <span className="shrink-0 text-xs text-fg-muted tabular-nums">
                      {formatHours(s.from)} → <span className="font-semibold text-fg">{formatHours(s.to)}</span>
                    </span>
                    <span className="shrink-0 w-20 text-right text-xs tabular-nums text-fg">
                      {s.cost == null ? <span className="text-warning">cost not set</span> : s.cost ? money(s.cost, currency) : "free"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-fg">
                Extra cost <span className="font-semibold tabular-nums">{money(result.cost, currency)}</span>
                {result.unknown ? <span className="text-fg-muted"> + {result.unknown} without a cost</span> : null}
                {result.reached ? null : <span className="text-danger"> · still not enough to make the date</span>}
              </p>
            </>
          ) : (
            <p className="text-sm text-fg-muted">
              Nothing here can go faster: give work items a best case below their likely time, or a &quot;Rush&quot; time.
            </p>
          )}
        </div>
      ) : null}
    </ModalShell>
  );
}
