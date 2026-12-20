"use client";

// Areas and their movez-studio organizations (Planner → Areas). Only for
// accounts with "Allow Movez Studio" on: otherwise /api/studio/orgs answers
// not_connected and nothing here is shown. With the switch on but Studio not
// answering, the area page says so ("Movez-Studio unavailable", the reason in
// a "?"). Studio owns the org's details (mission, vision, functions…); the
// area only shows them. Merging makes an area the org: it takes the org's
// name, and an area Studio already made for the org is emptied into it
// (POST /api/studio/merge; decisions in src/lib/business/studioMerge.js).

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ModalShell from "@/components/planner/ModalShell";
import { HelpTip } from "@/components/business/IdeaTasks";
import { useRowPopover } from "@/hooks/useRowPopover";
import { apiJson, isSignedIn } from "@/lib/plannerApi";
import { functionsOf } from "@/lib/business/functions";
import { mergeCandidates, orgCandidates } from "@/lib/business/studioMerge";

// One request per page view, shared by every user of the hook; reload() asks again.
let pending = null;
const listeners = new Set();
function loadStudioOrgs(fresh = false) {
  if (!pending || fresh) {
    pending = apiJson(`/api/studio/orgs${fresh ? "?fresh=1" : ""}`).catch((error) => ({ connected: false, code: "failed", message: error?.message }));
    if (fresh) listeners.forEach((fn) => fn(pending));
  }
  return pending;
}

const REASONS = {
  auth: "PomoDRIVE's Studio key needs “Org status”: make one in Studio → Admin → News → App keys and set HUB_STATUS_API_KEY.",
  no_user: "movez-studio has no user with your email, nor with the other Studio emails in Settings → Connections.",
  timeout: "movez-studio took too long to answer. Try again in a moment.",
  connect_failed: "movez-studio could not be reached. Is it running?",
  not_configured: "PomoDRIVE has no movez-studio address and key yet (HUB_STATUS_URL and HUB_STATUS_API_KEY).",
  failed: "movez-studio could not send your organizations.",
};

const stateOf = (res) => {
  if (res?.connected) return { status: "connected", orgs: Array.isArray(res.orgs) ? res.orgs : [], reason: "" };
  if (!res || res.code === "not_connected") return { status: "off", orgs: [], reason: "" };
  return { status: "unavailable", orgs: [], reason: REASONS[res.code] || res.message || REASONS.failed };
};

/**
 * { status: "loading" | "off" | "connected" | "unavailable", orgs, reason, reload }.
 * `off`: the account has no Studio connection (show nothing).
 */
export function useStudioOrgs() {
  const [state, setState] = useState({ status: "loading", orgs: [], reason: "" });
  useEffect(() => {
    if (!isSignedIn()) {
      setState({ status: "off", orgs: [], reason: "" });
      return undefined;
    }
    let live = true;
    const take = (promise) => promise.then((res) => live && setState(stateOf(res)));
    listeners.add(take);
    take(loadStudioOrgs());
    return () => { live = false; listeners.delete(take); };
  }, []);
  const reload = useCallback(() => loadStudioOrgs(true), []);
  return { ...state, connected: state.status === "connected", reload };
}

export function StudioIcon({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="8" width="16" height="12" rx="3" />
      <path d="M12 8V5M9 13v1M15 13v1M9.5 17h5" />
      <circle cx="12" cy="3.5" r="1.2" />
    </svg>
  );
}

function MergeIcon({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="12" r="2.5" />
      <path d="M6 8.5v7M8.3 7.2C12 8 13 10 15.5 11.4M8.3 16.8C12 16 13 14 15.5 12.6" />
    </svg>
  );
}

/** A hover/focus tip around its child, for the muted pill (no "?" of its own). */
function Tip({ text, children }) {
  return (
    <span className="relative inline-flex group">
      {children}
      <span role="tooltip" className="pointer-events-none absolute right-0 top-full mt-1.5 z-30 w-56 rounded-lg bg-fg text-surface text-xs leading-snug px-2.5 py-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
        {text}
      </span>
    </span>
  );
}

const pillClass = "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary";

/** "Movez-Studio unavailable", with the reason in a "?". */
export function StudioUnavailable({ reason, align = "end" }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`${pillClass} border-edge text-fg-subtle`}>
        <StudioIcon />
        Movez-Studio unavailable
      </span>
      <HelpTip align={align}>{reason}</HelpTip>
    </span>
  );
}

/**
 * The area header's control: "Connected · Movez-Studio" (menu: Open in
 * Studio, Disconnect), a muted pill when the org isn't shared with this
 * account, "Merge with a Studio organization" when the area has no org,
 * "Movez-Studio unavailable" when Studio doesn't answer, nothing when off.
 */
export function StudioPill({ project, projects = [], studio, onUpdateProject, onMerged }) {
  const [menu, setMenu] = useState(false);
  const [merging, setMerging] = useState(false);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const style = useRowPopover(menu, triggerRef, menuRef);

  useEffect(() => {
    if (!menu) return undefined;
    const outside = (e) => {
      if (!menuRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) setMenu(false);
    };
    const key = (e) => e.key === "Escape" && setMenu(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", key);
    };
  }, [menu]);

  if (!project || studio.status === "off" || studio.status === "loading") return null;
  if (studio.status === "unavailable") return <StudioUnavailable reason={studio.reason} />;
  const org = project.studioOrg ? studio.orgs.find((o) => o.id === project.studioOrg) : null;

  if (!project.studioOrg) {
    return (
      <>
        <button type="button" className={`${pillClass} border-edge text-fg-muted hover:text-fg hover:bg-surface/60`} onClick={() => setMerging(true)}>
          <MergeIcon />
          Merge with a Studio organization
        </button>
        {merging && (
          <MergeDialog
            area={project}
            projects={projects}
            orgs={studio.orgs}
            onClose={() => setMerging(false)}
            onMerged={(result) => { setMerging(false); onMerged?.(result); }}
          />
        )}
      </>
    );
  }

  const disconnectMenu = menu && createPortal(
    <div ref={menuRef} style={style} role="menu" className="z-[9999] min-w-44 rounded-xl border border-edge bg-surface p-1 shadow-xl">
      {org?.url && (
        <a role="menuitem" href={org.url} target="_blank" rel="noopener noreferrer" className="block rounded-lg px-3 py-2 text-sm text-fg hover:bg-surface-hover" onClick={() => setMenu(false)}>
          Open in Studio
        </a>
      )}
      <button role="menuitem" type="button" className="block w-full text-left rounded-lg px-3 py-2 text-sm text-danger hover:bg-surface-hover" onClick={() => { setMenu(false); onUpdateProject?.({ studioOrg: null }); }}>
        Disconnect
      </button>
    </div>,
    document.body,
  );

  const pill = (
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="menu"
      aria-expanded={menu}
      onClick={() => setMenu((v) => !v)}
      className={`${pillClass} ${org ? "border-primary/40 bg-primary-soft text-fg hover:bg-primary-soft/70" : "border-edge text-fg-subtle"}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${org ? "bg-success" : "bg-fg-subtle"}`} aria-hidden="true" />
      Connected
      <StudioIcon className={`w-3.5 h-3.5 ${org ? "text-primary" : ""}`} />
      Movez-Studio
    </button>
  );

  return (
    <>
      {org ? pill : <Tip text="This Studio organization isn't shared with your account.">{pill}</Tip>}
      {disconnectMenu}
    </>
  );
}

function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-fg-subtle">{label}</p>
      <div className="text-sm text-fg mt-0.5 whitespace-pre-wrap break-words">{children}</div>
    </div>
  );
}

const Chips = ({ items }) => (
  <div className="flex flex-wrap gap-1.5 mt-1">
    {items.map((item) => (
      <span key={item.key} className={`rounded-full border px-2 py-0.5 text-xs ${item.strong ? "border-primary/40 bg-primary-soft text-fg" : "border-edge bg-surface text-fg"}`}>{item.label}</span>
    ))}
  </div>
);

/** The org's details from Studio, read only, under the area header. */
// Superseded on the area page by the folded Studio strip in ProjectPageView;
// kept for any other caller.
export function StudioDetails({ project, studio }) {
  if (!studio.connected || !project?.studioOrg) return null;
  const org = studio.orgs.find((o) => o.id === project.studioOrg);
  if (!org) return null;
  const p = org.profile || {};
  const values = (Array.isArray(p.values) ? p.values : []).filter(Boolean).map((v) => ({ key: v, label: v }));
  const functions = functionsOf(p.functions).map((f) => ({ key: f.id, label: f.name, strong: f.core }));
  const text = [["Description", p.description], ["Industry", p.industry], ["Mission", p.mission], ["Vision", p.vision], ["Purpose", p.purpose]].filter(([, v]) => String(v || "").trim());
  const empty = !text.length && !values.length && !functions.length;

  return (
    <section className="rounded-2xl border border-edge bg-surface px-4 py-3" aria-label="From Movez-Studio">
      <div className="flex items-center gap-2">
        <StudioIcon className="w-4 h-4 text-primary" />
        <h3 className="text-sm font-semibold text-fg flex-1 min-w-0 truncate">From Movez-Studio</h3>
        {org.url && (
          <a href={org.url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-primary hover:underline whitespace-nowrap">
            Open in Studio
          </a>
        )}
      </div>
      {empty ? (
        <p className="text-sm text-fg-muted mt-2">Nothing filled in yet in Studio.</p>
      ) : (
        <div className="grid gap-3 mt-3 sm:grid-cols-2">
          {text.map(([label, value]) => (
            <Field key={label} label={label}>{value}</Field>
          ))}
          {values.length > 0 && <div className="min-w-0"><p className="text-xs font-medium text-fg-subtle">Values</p><Chips items={values} /></div>}
          {functions.length > 0 && (
            <div className="min-w-0">
              <p className="text-xs font-medium text-fg-subtle flex items-center gap-1.5">Functions<HelpTip align="start">Core functions (highlighted) make and sell what the organization offers; the others support them.</HelpTip></p>
              <Chips items={functions} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const MATCH_LABEL = { 2: "Same name", 1: "Similar name" };
const MERGE_HELP = "The area takes the organization's name and shows its Studio details. If Studio already made an area for the organization, that area's projects, tasks and cycles move here and it is removed.";
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Choice({ onClick, title, badge, note }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-3 rounded-xl border border-edge px-3 py-2.5 text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary">
      <StudioIcon className="w-4 h-4 text-primary shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block truncate text-sm font-medium text-fg">{title}</span>
        {note ? <span className="block truncate text-xs text-fg-muted">{note}</span> : null}
      </span>
      {badge ? <span className="shrink-0 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">{badge}</span> : null}
    </button>
  );
}

/**
 * Merge an area with a Studio org. From the area page `area` is given and an
 * org is picked; from the Overview `org` is given and an area is picked. Then
 * a confirm step (from a dry run) says what happens before anything changes.
 */
export function MergeDialog({ area: fixedArea = null, org: fixedOrg = null, projects = [], orgs = [], onClose, onMerged }) {
  const [pick, setPick] = useState(null); // { area, org }
  const [preview, setPreview] = useState(null); // dry-run answer
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const areaOf = (id) => projects.find((p) => String(p._id) === String(id));
  const areaFor = (org) => projects.find((p) => p.studioOrg === org.id);

  const choose = async (area, org) => {
    setPick({ area, org });
    setPreview(null);
    setError("");
    setBusy(true);
    try {
      setPreview(await apiJson("/api/studio/merge", { method: "POST", body: JSON.stringify({ areaId: String(area._id), orgId: org.id, dryRun: true }) }));
    } catch (e) {
      setError(e?.message || "Could not check the merge.");
    } finally {
      setBusy(false);
    }
  };

  const merge = async () => {
    if (!pick || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await apiJson("/api/studio/merge", { method: "POST", body: JSON.stringify({ areaId: String(pick.area._id), orgId: pick.org.id }) });
      onMerged?.(res);
    } catch (e) {
      setError(e?.message || "Could not merge.");
      setBusy(false);
    }
  };

  const title = fixedArea ? `Merge ${fixedArea.name} with a Studio organization` : `Merge ${fixedOrg?.name} with an area`;
  const footer = pick ? (
    <>
      <button type="button" className="px-3 py-1.5 rounded-lg text-sm text-fg-muted hover:bg-surface-hover" onClick={() => { setPick(null); setPreview(null); setError(""); }} disabled={busy && !preview}>
        Back
      </button>
      <button type="button" className="px-3 py-1.5 rounded-lg bg-primary text-primary-fg text-sm font-medium disabled:opacity-50" onClick={merge} disabled={busy || !preview}>
        {busy && preview ? "Merging…" : "Merge"}
      </button>
    </>
  ) : null;

  let body;
  if (pick) {
    const removed = preview?.mergedFrom;
    const moved = preview?.moved || {};
    const what = [plural(moved.projects || 0, "project"), plural(moved.tasks || 0, "task"), plural(moved.cycles || 0, "cycle")].join(", ");
    body = (
      <div className="p-4 space-y-3" aria-live="polite">
        <div className="flex items-center gap-2 text-sm">
          <span className="rounded-lg border border-edge px-2 py-1 font-medium text-fg truncate">{pick.area.name}</span>
          <span aria-hidden="true" className="text-fg-subtle">→</span>
          <span className="rounded-lg border border-primary/40 bg-primary-soft px-2 py-1 font-medium text-fg truncate inline-flex items-center gap-1.5"><StudioIcon />{preview?.name || pick.org.name}</span>
        </div>
        {!preview && busy ? <p className="text-sm text-fg-muted">Checking…</p> : null}
        {preview ? (
          <ul className="space-y-1.5 text-sm text-fg">
            <li>{pick.area.name === preview.name ? `${pick.area.name} connects to Movez-Studio.` : `${pick.area.name} is renamed ${preview.name} and connects to Movez-Studio.`}</li>
            {removed ? <li className="text-danger">{`The area “${removed.name}” is removed; its ${what} move here.`}</li> : null}
          </ul>
        ) : null}
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      </div>
    );
  } else if (fixedArea) {
    const list = orgCandidates(fixedArea, orgs);
    body = list.length ? (
      <ul className="space-y-1.5 p-3">
        {list.map(({ org, match }) => {
          const has = areaFor(org);
          return (
            <li key={org.id}>
              <Choice onClick={() => choose(fixedArea, org)} title={org.name} badge={MATCH_LABEL[match]} note={has && String(has._id) !== String(fixedArea._id) ? `Has the area “${has.name}”` : ""} />
            </li>
          );
        })}
      </ul>
    ) : <p className="p-4 text-sm text-fg-muted">Your Studio account has no organizations yet.</p>;
  } else {
    const list = mergeCandidates(fixedOrg, projects.filter((p) => !p.isTemporary).map((p) => ({ ...p, id: String(p._id) })));
    body = list.length ? (
      <ul className="space-y-1.5 p-3">
        {list.map(({ area, match }) => (
          <li key={area.id}>
            <Choice onClick={() => choose(areaOf(area.id) || area, fixedOrg)} title={area.name} badge={MATCH_LABEL[match]} />
          </li>
        ))}
      </ul>
    ) : <p className="p-4 text-sm text-fg-muted">Every area is already connected to a Studio organization.</p>;
  }

  return (
    <ModalShell open onClose={onClose} title={title} size="sm" headerRight={<HelpTip>{MERGE_HELP}</HelpTip>} footer={footer}>
      {body}
    </ModalShell>
  );
}

/**
 * Planner → Areas → Overview: the account's Studio orgs. An org with an area
 * opens it; one without has "Add as area" and "Merge with an area…".
 * Nothing when the account has no Studio connection.
 */
export function StudioOrgsBlock({ projects = [], onOpenArea, onChanged }) {
  const studio = useStudioOrgs();
  const [merging, setMerging] = useState(null); // org
  const [adding, setAdding] = useState(null); // org id
  const [error, setError] = useState("");

  if (studio.status === "off" || studio.status === "loading") return null;

  const add = async (org) => {
    setAdding(org.id);
    setError("");
    try {
      const res = await apiJson("/api/studio/areas", { method: "POST", body: JSON.stringify({ orgId: org.id }) });
      onChanged?.({ project: res.project, mergedFrom: null });
    } catch (e) {
      setError(e?.message || "Could not add the area.");
    } finally {
      setAdding(null);
    }
  };

  return (
    <section aria-label="Movez-Studio" className="space-y-2">
      <div className="flex items-center gap-2">
        <StudioIcon className="w-4 h-4 text-primary" />
        <h2 className="text-base font-semibold text-fg">Movez-Studio</h2>
        <HelpTip align="start">Your organizations in Movez-Studio. Each one can be an area here: add it as a new area, or merge it with an area you already have.</HelpTip>
      </div>
      {studio.status === "unavailable" ? (
        <StudioUnavailable reason={studio.reason} align="start" />
      ) : studio.orgs.length ? (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
          {studio.orgs.map((org) => {
            const area = projects.find((p) => p.studioOrg === org.id);
            return (
              <li key={org.id} className="flex flex-col gap-2 rounded-xl border border-edge bg-surface px-3 py-2.5 min-w-0">
                <span className="truncate text-sm font-medium text-fg">{org.name}</span>
                {area ? (
                  <button type="button" onClick={() => onOpenArea?.(area)} className={`${pillClass} self-start max-w-full border-primary/40 bg-primary-soft text-fg hover:bg-primary-soft/70`}>
                    <span className="h-1.5 w-1.5 rounded-full bg-success shrink-0" aria-hidden="true" />
                    <span className="truncate">Area · {area.name}</span>
                  </button>
                ) : (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <button type="button" disabled={adding === org.id} onClick={() => add(org)} className="px-2.5 py-1 rounded-full bg-primary text-primary-fg text-xs font-medium whitespace-nowrap disabled:opacity-50">
                      {adding === org.id ? "Adding…" : "Add as area"}
                    </button>
                    <button type="button" onClick={() => setMerging(org)} className={`${pillClass} border-edge text-fg-muted hover:text-fg`}>
                      <MergeIcon />
                      Merge with an area…
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-fg-muted">Your Studio account has no organizations yet.</p>
      )}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {merging ? (
        <MergeDialog
          org={merging}
          projects={projects}
          orgs={studio.orgs}
          onClose={() => setMerging(null)}
          onMerged={(result) => { setMerging(null); onChanged?.(result); }}
        />
      ) : null}
    </section>
  );
}
