"use client";

// Capture: the fastest way to write something down. On Android it is a
// home-screen icon of its own (long-press the PomoDRIVE icon → drag "New
// note" or "New idea" out; see the shortcuts in site.webmanifest), so a
// thought goes in without opening the app's dashboard.
//
//   Note  → a new notebook note (first line = title)
//   Idea  → the Inbox of an area (first line = idea, the rest = notes;
//           the area last used is picked again), optionally broken down
//           into tasks with time estimates by the AI before it is saved
//
// ?mode=idea opens on Idea. What is typed is kept in localStorage until it
// is saved, so closing the app by mistake loses nothing.

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import BrandLoader from "@/components/brand/BrandLoader";
import Dropdown from "@/components/ui/Dropdown";
import { useAccess, useFeatureGate } from "@/lib/access/client";
import { notebookApi } from "@/lib/notebook/client";
import { businessApi } from "@/lib/business/client";
import { LIMITS } from "@/lib/business/phases";
import { Segmented } from "@/components/notebook/notebookUi";
import { ActionButton, IconX } from "@/components/business/businessUi";
import IdeaTasks, { savedTasks } from "@/components/business/IdeaTasks";

const DRAFT_KEY = "capture:draft";
const MODE_KEY = "capture:mode";
const AREA_KEY = "capture:area";

/** First line → title, the rest → body. */
function splitText(text) {
  const trimmed = text.replace(/^\s+/, "");
  const nl = trimmed.indexOf("\n");
  const first = (nl === -1 ? trimmed : trimmed.slice(0, nl)).trim();
  const rest = nl === -1 ? "" : trimmed.slice(nl + 1).trim();
  return { first, rest };
}

function CaptureInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { loading: accessLoading, signedIn } = useAccess();
  const notebookGate = useFeatureGate("notebook");
  const businessGate = useFeatureGate("business");
  const ideasAvailable = businessGate.allowed && !businessGate.hidden;
  const notesAvailable = notebookGate.allowed && !notebookGate.hidden;

  const [mode, setMode] = useState(() => {
    if (params.get("mode") === "idea" || params.get("mode") === "note") return params.get("mode");
    if (typeof window !== "undefined") return localStorage.getItem(MODE_KEY) || "note";
    return "note";
  });
  const [text, setText] = useState(() => (typeof window !== "undefined" ? localStorage.getItem(DRAFT_KEY) || "" : ""));
  const [tasks, setTasks] = useState([]);
  const [areas, setAreas] = useState(null);
  const [area, setArea] = useState(null);
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState(null); // { kind, href }
  const textRef = useRef(null);

  // An account that cannot use one of the two kinds gets the other.
  const effectiveMode = mode === "idea" && !ideasAvailable ? "note" : mode === "note" && !notesAvailable && ideasAvailable ? "idea" : mode;

  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, text);
  }, [text]);
  useEffect(() => {
    localStorage.setItem(MODE_KEY, mode);
  }, [mode]);
  useEffect(() => {
    textRef.current?.focus();
  }, [effectiveMode]);

  // The areas an idea can be for, fetched the first time Idea is open.
  useEffect(() => {
    if (effectiveMode !== "idea" || areas !== null || !ideasAvailable) return;
    businessApi("/api/business/ideas")
      .then((res) => {
        const list = res.areas || [];
        setAreas(list);
        // Every idea belongs to an area: the one used last, else the first.
        const last = localStorage.getItem(AREA_KEY);
        setArea(list.some((a) => a.id === last) ? last : list[0]?.id || null);
      })
      .catch(() => setAreas([]));
  }, [effectiveMode, areas, ideasAvailable]);

  const { first, rest } = splitText(text);

  const save = useCallback(async () => {
    if (!first || saving) return;
    if (effectiveMode === "idea" && !area) {
      toast.error("Pick the area it is for.");
      return;
    }
    setSaving(true);
    try {
      if (effectiveMode === "note") {
        const res = await notebookApi("/api/notebook/documents", {
          method: "POST",
          body: { title: first.slice(0, 200), text: rest || undefined },
        });
        setLastSaved({ kind: "Note", href: `/notebook?doc=${res.document.id}` });
      } else {
        await businessApi("/api/business/ideas", {
          method: "POST",
          body: { title: first.slice(0, LIMITS.title), notes: rest.slice(0, LIMITS.notes), area, tasks: savedTasks(tasks), source: "capture" },
        });
        localStorage.setItem(AREA_KEY, area);
        setLastSaved({ kind: "Idea", href: `/operations?section=areas&view=area&area=${area}` });
      }
      setText("");
      setTasks([]);
      localStorage.removeItem(DRAFT_KEY);
      textRef.current?.focus();
    } catch (e) {
      toast.error(e.message || "Could not save. Your text is kept.");
    } finally {
      setSaving(false);
    }
  }, [first, rest, saving, effectiveMode, area, tasks]);

  const close = () => {
    if (window.history.length > 1) router.back();
    else router.replace("/timer");
  };

  if (accessLoading) return <BrandLoader screen />;
  if (!signedIn) {
    return (
      <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-3 p-6 text-center bg-bg">
        <p className="text-sm text-fg">Sign in to PomoDRIVE first, then open Capture again.</p>
        <Link href="/" className="text-sm font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </div>
    );
  }

  const modes = [
    notesAvailable ? { value: "note", label: "Note" } : null,
    ideasAvailable ? { value: "idea", label: "Idea" } : null,
  ].filter(Boolean);

  return (
    // A layer of its own over the whole screen: the root layout's padding for
    // the navbar does not apply to a page that has none.
    <div className="fixed inset-0 z-40 overflow-y-auto flex flex-col bg-bg" data-testid="capture">
      <header className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 bg-surface border-b border-edge pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button type="button" onClick={close} className="p-2 -ml-1 rounded-lg text-fg-muted hover:text-fg hover:bg-surface-hover" aria-label="Close">
          <IconX className="w-4 h-4" />
        </button>
        {modes.length > 1 ? <Segmented value={effectiveMode} options={modes} onChange={setMode} size="md" label="Kind" /> : null}
        <span className="flex-1" />
        <ActionButton tone="primary" busy={saving} disabled={!first} onClick={save}>
          Save {effectiveMode === "idea" ? "idea" : "note"}
        </ActionButton>
      </header>

      <main className="flex-1 flex flex-col w-full max-w-2xl mx-auto px-4 py-3 gap-3">
        {lastSaved ? (
          <div className="flex items-center gap-2 text-sm text-fg-muted" role="status">
            <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
            {lastSaved.kind} saved.
            <Link href={lastSaved.href} className="font-semibold text-primary hover:underline">
              Open
            </Link>
          </div>
        ) : null}
        <textarea
          ref={textRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value.slice(0, 20000));
            if (lastSaved) setLastSaved(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
          }}
          placeholder={
            effectiveMode === "idea" ? "The idea on the first line.\nDetails below, if any." : "Title on the first line.\nThe note below."
          }
          className={`w-full ${effectiveMode === "idea" ? "min-h-[9rem]" : "flex-1 min-h-[50svh]"} bg-transparent text-base text-fg outline-none placeholder:text-fg-subtle resize-none`}
          aria-label={effectiveMode === "idea" ? "Idea" : "Note"}
        />

        {effectiveMode === "idea" ? (
          <div className="space-y-3 pt-3 border-t border-edge">
            {areas && !areas.length ? (
              <p className="text-sm text-fg-muted">An idea belongs to an area. Create one in Operations → Areas first.</p>
            ) : null}
            {areas?.length ? (
              <Dropdown
                value={area}
                onChange={setArea}
                options={areas.map((a) => ({ value: a.id, label: a.business && a.business.name !== a.name ? `${a.name} · ${a.business.name}` : a.name }))}
                placeholder="Which area is it for?"
                label="For"
              />
            ) : null}
            <IdeaTasks
              idea={{ title: first, notes: rest }}
              tasks={tasks}
              onChange={setTasks}
              businessId={areas?.find((a) => a.id === area)?.business?.id || null}
            />
          </div>
        ) : null}
      </main>
    </div>
  );
}

export default function CapturePage() {
  return (
    <Suspense fallback={<BrandLoader screen />}>
      <CaptureInner />
    </Suspense>
  );
}
