"use client";

// Read-only status of a business's movez-studio org, opened from its row in
// the Plan: campaigns that are not finished, Studio jobs under way, website
// builds and posts scheduled this week, each linking into movez-studio.

import React from "react";
import ModalShell from "@/components/planner/ModalShell";
import { IconExternal } from "@/components/business/businessUi";
import { shortDate } from "@/lib/business/dates";

const CAMPAIGN_TONE = {
  active: "bg-success/10 text-success",
  planned: "bg-primary-soft text-primary",
  paused: "bg-warning/10 text-warning",
};
const BUILD_LABEL = { idea: "Idea", draft: "Draft", live: "Live" };
const day = (value) => (value ? String(value).slice(0, 10) : "");

function Section({ title, count, children }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold text-fg">
        {title} <span className="text-fg-subtle font-normal tabular-nums">{count}</span>
      </h3>
      {children}
    </section>
  );
}

function Row({ href, children, right = null }) {
  const body = (
    <>
      <span className="min-w-0 flex-1 truncate text-sm text-fg">{children}</span>
      {right}
      {href ? <IconExternal className="w-3.5 h-3.5 shrink-0 text-fg-subtle" /> : null}
    </>
  );
  const className = "flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-edge bg-surface-2";
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${className} hover:border-edge-strong`}>
      {body}
    </a>
  ) : (
    <div className={className}>{body}</div>
  );
}

const Pill = ({ className = "bg-surface-hover text-fg-muted", children }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold ${className}`}>{children}</span>
);

export default function StudioStatusDialog({ business, org, onClose }) {
  const open = Boolean(business && org);
  const campaigns = org?.campaigns || [];
  const jobs = org?.jobs || [];
  const projects = org?.projects || [];
  const quiet = !campaigns.length && !jobs.length && !projects.length && !org?.postsThisWeek;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      bodyClassName="px-5 py-4"
      title={org ? `${org.name} in movez-studio` : ""}
      headerRight={
        org ? (
          <a
            href={org.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-semibold text-primary hover:bg-surface-hover"
          >
            <IconExternal className="w-3.5 h-3.5" /> Open
          </a>
        ) : null
      }
    >
      {open ? (
        <div className="space-y-4">
          {quiet ? <p className="text-sm text-fg-muted">Nothing open in this org: no campaigns, jobs or builds.</p> : null}
          {org.postsThisWeek ? (
            <p className="text-sm text-fg">
              <span className="font-semibold tabular-nums">{org.postsThisWeek}</span> posts scheduled in the next 7 days.
            </p>
          ) : null}
          {campaigns.length ? (
            <Section title="Campaigns" count={campaigns.length}>
              {campaigns.map((c) => (
                <Row
                  key={c.id}
                  href={c.url}
                  right={
                    <>
                      <span className="shrink-0 text-[11px] text-fg-subtle tabular-nums">
                        {shortDate(day(c.startDate))} – {shortDate(day(c.endDate))}
                      </span>
                      <Pill className={CAMPAIGN_TONE[c.status]}>{c.status[0].toUpperCase() + c.status.slice(1)}</Pill>
                    </>
                  }
                >
                  {c.name}
                </Row>
              ))}
            </Section>
          ) : null}
          {jobs.length ? (
            <Section title="Studio jobs under way" count={jobs.length}>
              {jobs.map((j) => (
                <Row key={j.id} href={org.url} right={<Pill>{j.status === "waiting" ? "Waiting for you" : "Running"}</Pill>}>
                  {j.title}
                </Row>
              ))}
            </Section>
          ) : null}
          {projects.length ? (
            <Section title="Website builds" count={projects.length}>
              {projects.map((p) => (
                <Row key={p.id} href={p.liveUrl || p.url} right={<Pill className={p.status === "live" ? CAMPAIGN_TONE.active : undefined}>{BUILD_LABEL[p.status] || p.status}</Pill>}>
                  {p.name}
                </Row>
              ))}
            </Section>
          ) : null}
        </div>
      ) : null}
    </ModalShell>
  );
}
