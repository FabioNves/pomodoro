"use client";

// An area's link to its movez-studio organization (Planner → Areas → Area).
// Only for accounts with "Allow Movez Studio" on: otherwise /api/studio/orgs
// answers connected: false and nothing here is shown. Studio owns the org's
// details (mission, vision, functions…); the area only shows them.

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ModalShell from "@/components/planner/ModalShell";
import { useRowPopover } from "@/hooks/useRowPopover";
import { apiJson, isSignedIn } from "@/lib/plannerApi";
import { functionName } from "@/lib/business/functions";

const normalise = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// One request per page view, shared by every area page.
let pending = null;
function loadStudioOrgs(fresh = false) {
  if (!pending || fresh) {
    pending = apiJson(`/api/studio/orgs${fresh ? "?fresh=1" : ""}`).catch(() => ({ connected: false }));
  }
  return pending;
}

/** { connected, orgs } once loaded; connected is false until then. */
export function useStudioOrgs() {
  const [state, setState] = useState({ connected: false, orgs: [] });
  useEffect(() => {
    if (!isSignedIn()) return undefined;
    let live = true;
    loadStudioOrgs().then((res) => live && setState({ connected: Boolean(res?.connected), orgs: Array.isArray(res?.orgs) ? res.orgs : [] }));
    return () => { live = false; };
  }, []);
  return state;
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

/** A hover/focus tip under its child (the planner has no shared tooltip component). */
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

/**
 * The header control: "Connected · Movez-Studio" (menu with Disconnect), a
 * muted pill when the org isn't shared with this account, or "Connect to
 * Movez-Studio" when the area has no org. Nothing when not connected.
 */
export function StudioPill({ project, studio, onUpdateProject }) {
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState(false);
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

  if (!studio.connected || !project) return null;
  const org = project.studioOrg ? studio.orgs.find((o) => o.id === project.studioOrg) : null;

  if (!project.studioOrg) {
    return (
      <>
        <button type="button" className={`${pillClass} border-edge text-fg-muted hover:text-fg hover:bg-surface/60`} onClick={() => setPicking(true)}>
          <StudioIcon />
          Connect to Movez-Studio
        </button>
        {picking && (
          <ConnectStudioDialog
            project={project}
            orgs={studio.orgs}
            onClose={() => setPicking(false)}
            onPick={(id) => { setPicking(false); onUpdateProject?.({ studioOrg: id }); }}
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
    {items.map((item) => <span key={item} className="rounded-full border border-edge bg-surface px-2 py-0.5 text-xs text-fg">{item}</span>)}
  </div>
);

/** The org's details from Studio, read only, under the area header. */
export function StudioDetails({ project, studio }) {
  if (!studio.connected || !project?.studioOrg) return null;
  const org = studio.orgs.find((o) => o.id === project.studioOrg);
  if (!org) return null;
  const p = org.profile || {};
  const values = (Array.isArray(p.values) ? p.values : []).filter(Boolean);
  const functions = (Array.isArray(p.functions) ? p.functions : []).map(functionName).filter(Boolean);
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
          {functions.length > 0 && <div className="min-w-0"><p className="text-xs font-medium text-fg-subtle">Functions</p><Chips items={functions} /></div>}
        </div>
      )}
    </section>
  );
}

/** Pick the Studio organization this area stands for; the same-name one first. */
function ConnectStudioDialog({ project, orgs, onClose, onPick }) {
  const name = normalise(project.name);
  const same = (org) => name && (normalise(org.name) === name || normalise(org.slug) === name);
  const sorted = [...orgs].sort((a, b) => Number(same(b)) - Number(same(a)) || String(a.name).localeCompare(String(b.name)));
  return (
    <ModalShell open onClose={onClose} title="Connect to Movez-Studio" size="sm">
      {sorted.length ? (
        <ul className="space-y-1.5 p-3">
          {sorted.map((org) => (
            <li key={org.id}>
              <button type="button" onClick={() => onPick(org.id)} className="w-full flex items-center gap-3 rounded-xl border border-edge px-3 py-2.5 text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary">
                <StudioIcon className="w-4 h-4 text-primary shrink-0" />
                <span className="flex-1 min-w-0 truncate text-sm font-medium text-fg">{org.name}</span>
                {same(org) && <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">Same name</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-4 text-sm text-fg-muted">Your Studio account has no organizations yet.</p>
      )}
    </ModalShell>
  );
}
