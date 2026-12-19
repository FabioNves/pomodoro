"use client";

import React, { useEffect, useState } from "react";
import { notebookApi } from "@/lib/notebook/client";
import { Locked } from "@/components/access/Gate";
import Toggle from "@/components/settings/Toggle";

// Settings → Connections. One row per app that may read this account; today
// only Movez Studio, which reads saved posts and Instagram bookmarks as
// inspiration. Studio signs in through the Movez hub with the Studio user's
// email, so there is no key: this switch is the whole consent.

function when(iso) {
  if (!iso) return "never";
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function StudioConnection() {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState("loading"); // loading | ready | busy | error
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    notebookApi("/api/integrations/studio/settings")
      .then((d) => alive && (setData(d), setState("ready")))
      .catch((e) => alive && (setError(e.message || "Could not load the connection."), setState("error")));
    return () => { alive = false; };
  }, []);

  async function save(patch) {
    setState("busy"); setError("");
    try { setData(await notebookApi("/api/integrations/studio/settings", { method: "PUT", body: patch })); return true; }
    catch (e) { setError(e.message || "Could not save."); return false; }
    finally { setState("ready"); }
  }

  async function addEmail(e) {
    e.preventDefault();
    const email = draft.trim();
    if (!email) return;
    if (await save({ studioEmails: [...(data?.studioEmails || []), email] })) setDraft("");
  }

  const busy = state !== "ready";
  const emails = data?.studioEmails || [];
  return (
    <div className="bg-surface-2 p-4 rounded-lg space-y-3 transition-colors duration-300">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium text-sm text-fg">Movez Studio</p>
          <p className="text-xs text-fg-muted">Allow Movez Studio to read my saved posts and Instagram bookmarks as inspiration, to make an area for each organization I create there, and to show each connected area its Studio details (mission, vision, functions).</p>
          <p className="text-xs text-fg-subtle mt-1">
            Studio signs in through the Movez hub with your Studio email{data?.email ? <> (<span className="text-fg">{data.email}</span>)</> : null}, so there is no key to copy.
            {data?.enabled ? <> Last read by Studio: {when(data.lastReadAt)}.</> : null}
          </p>
        </div>
        <Toggle checked={!!data?.enabled} onChange={(on) => !busy && save({ enabled: on })} label="Allow Movez Studio" />
      </div>
      {data && (
        <div className="space-y-2 border-t border-edge pt-3">
          <p className="text-xs text-fg-muted">Also allow these Studio emails <span className="text-fg-subtle">(if you use another email in Studio, up to {data.maxStudioEmails})</span></p>
          {emails.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {emails.map((email) => (
                <li key={email} className="flex items-center gap-1 text-xs pl-2 pr-1 py-1 rounded-md bg-surface border border-edge text-fg">
                  {email}
                  <button type="button" disabled={busy} onClick={() => save({ studioEmails: emails.filter((x) => x !== email) })} aria-label={`Remove ${email}`} className="px-1 text-fg-muted hover:text-danger disabled:opacity-50">×</button>
                </li>
              ))}
            </ul>
          )}
          {emails.length < data.maxStudioEmails && (
            <form onSubmit={addEmail} className="flex gap-2">
              <input type="email" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="studio@example.com" aria-label="Another Studio email" className="flex-1 min-w-0 text-xs px-2 py-1.5 rounded-md bg-surface border border-edge text-fg" />
              <button type="submit" disabled={busy || !draft.trim()} className="text-xs px-3 py-1.5 rounded-lg border border-edge text-primary hover:bg-surface disabled:opacity-50 transition-colors">Add</button>
            </form>
          )}
        </div>
      )}
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
    </div>
  );
}

export default function ConnectionsSettings() {
  return (
    <div className="bg-surface rounded-lg p-6 border border-edge mb-6 transition-colors duration-300 shadow-md">
      <h2 className="text-2xl font-semibold mb-4 flex items-center gap-2 text-fg">
        <svg className="w-6 h-6 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" />
          <path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" />
        </svg>
        Connections
      </h2>
      <Locked feature="notebook" layout="block">
        <StudioConnection />
      </Locked>
    </div>
  );
}
