"use client";

import React, { useEffect, useState } from "react";
import { notebookApi } from "@/lib/notebook/client";
import { Locked } from "@/components/access/Gate";

// Settings → Connections. One row per app that may read this account; today
// only Movez Studio, which reads saved posts and Instagram bookmarks as
// inspiration. The key is shown once, right after it is made.

const STUDIO = "movez-studio";

function when(iso) {
  if (!iso) return "never";
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function StudioConnection() {
  const [key, setKey] = useState(null);
  const [secret, setSecret] = useState("");
  const [state, setState] = useState("loading"); // loading | ready | busy | error
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    notebookApi(`/api/integrations/keys?integration=${STUDIO}`)
      .then((data) => alive && (setKey(data.key), setState("ready")))
      .catch((e) => alive && (setError(e.message || "Could not load the connection."), setState("error")));
    return () => { alive = false; };
  }, []);

  async function create() {
    if (key && !window.confirm("Make a new key? The current one stops working, so Movez Studio needs the new one.")) return;
    setState("busy"); setError(""); setCopied(false);
    try {
      const data = await notebookApi("/api/integrations/keys", { method: "POST", body: { integration: STUDIO } });
      setKey(data.key); setSecret(data.secret);
    } catch (e) { setError(e.message || "Could not create the key."); }
    setState("ready");
  }

  async function revoke() {
    if (!window.confirm("Disconnect Movez Studio? Its key stops working at once.")) return;
    setState("busy"); setError("");
    try {
      await notebookApi("/api/integrations/keys", { method: "DELETE", body: { integration: STUDIO } });
      setKey(null); setSecret("");
    } catch (e) { setError(e.message || "Could not revoke the key."); }
    setState("ready");
  }

  async function copy() {
    try { await navigator.clipboard.writeText(secret); setCopied(true); } catch { setError("Copy failed: select the key and copy it."); }
  }

  const busy = state === "busy" || state === "loading";
  return (
    <div className="bg-surface-2 p-4 rounded-lg space-y-3 transition-colors duration-300">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <p className="font-medium text-sm text-fg">Movez Studio</p>
          <p className="text-xs text-fg-muted">Lets Movez Studio read your saved posts and Instagram bookmarks as inspiration. Read only.</p>
          {state !== "loading" && (
            <p className="text-xs text-fg-subtle mt-1">
              {key ? <>Connected · key <code className="text-fg">{key.prefix}…</code> · made {when(key.createdAt)} · last used {when(key.lastUsedAt)}</> : "Not connected"}
            </p>
          )}
        </div>
        <div className="flex gap-2 shrink-0">
          <button type="button" disabled={busy} onClick={create} className="text-sm px-3 py-1.5 rounded-lg bg-primary text-primary-fg hover:opacity-90 disabled:opacity-50 transition-opacity">
            {key ? "New key" : "Create key"}
          </button>
          {key && (
            <button type="button" disabled={busy} onClick={revoke} className="text-sm px-3 py-1.5 rounded-lg border border-edge text-fg-muted hover:text-danger hover:border-danger/50 disabled:opacity-50 transition-colors">
              Revoke
            </button>
          )}
        </div>
      </div>
      {secret && (
        <div className="rounded-lg border border-primary/40 bg-primary-soft p-3 space-y-2" role="status">
          <p className="text-xs text-fg">Copy this key now: it is shown only once. Paste it in Movez Studio → Creative → Inspiration → PomoDRIVE.</p>
          <div className="flex gap-2 items-center">
            <input readOnly value={secret} onFocus={(e) => e.target.select()} aria-label="Movez Studio key" className="flex-1 min-w-0 font-mono text-xs px-2 py-1.5 rounded-md bg-surface border border-edge text-fg" />
            <button type="button" onClick={copy} className="text-xs px-3 py-1.5 rounded-lg border border-edge text-primary hover:bg-surface transition-colors">{copied ? "Copied" : "Copy"}</button>
          </div>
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
