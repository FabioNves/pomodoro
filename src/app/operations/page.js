"use client";

// Operations: the running side of things, as sections in a sidebar like the
// planner's. Areas (the default) is every area with its projects, goals and
// tasks (src/components/areas/AreasApp: ?view=overview|plan|area, ?area=); it
// was the planner's Areas tab, and it replaced the Business and Business v2
// sections and the Inbox, whose ideas are now in each area (their links are
// sent to it: RETIRED). The Plan (all open work on one chart) is one of its
// views too. Personal Budget the monthly money view (src/components/budget). The open
// section is ?section= (absent means DEFAULT_SECTION); each section keeps the
// rest of the query for itself: Areas ?view= / ?area=, the budget ?view= /
// ?month= / ?year=.

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { jwtDecode } from "jwt-decode";
import Navbar from "@/components/Navbar";
import AreasApp from "@/components/areas/AreasApp";
import { SUBNAV_SLOT } from "@/components/areas/AreasNav";
import { IconArea, IconBudget } from "@/components/areas/AreaIcons";
import BudgetApp from "@/components/budget/BudgetApp";
import { LockedScreen } from "@/components/access/Gate";
import { useAccess } from "@/lib/access/client";
import BrandLoader from "@/components/brand/BrandLoader";

const SECTIONS = [
  { key: "areas", Icon: IconArea, label: "Areas", hint: "Areas, their projects, goals and tasks", feature: "planner" },
  { key: "budget", Icon: IconBudget, label: "Personal Budget", short: "Budget", hint: "Income, expenses and investments", feature: "budget" },
];
const DEFAULT_SECTION = "areas";
// Retired sections: their links open Areas (Business v2's ?area= the area page).
// The Inbox's ideas are in each area now, and the Plan is a view of Areas.
const RETIRED = new Set(["business", "business2", "inbox", "plan"]);

function OperationsInner({ user, onLogout }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const access = useAccess();
  // Admin-only sections are left out for everyone else, as in the navbar.
  const sections = SECTIONS.filter((s) => !(s.feature && access.hidden(s.feature)));
  const sectionParam = searchParams.get("section");
  useEffect(() => {
    if (!RETIRED.has(sectionParam)) return;
    if (sectionParam === "plan") {
      router.replace("/operations?section=areas");
      return;
    }
    const area = sectionParam === "business2" ? searchParams.get("area") : null;
    router.replace(`/operations?section=areas${area ? `&view=area&area=${encodeURIComponent(area)}` : ""}`);
  }, [sectionParam, searchParams, router]);
  const active =
    sections.find((s) => s.key === sectionParam) ||
    sections.find((s) => s.key === DEFAULT_SECTION) ||
    sections[0];

  // A section's own query (?b=, ?phase=…) means nothing to the others, so
  // switching starts from a clean one.
  const setSection = useCallback(
    (key) => router.push(`/operations?section=${key}`, { scroll: false }),
    [router],
  );

  const nav = (
    <nav
      className="bg-surface border border-edge rounded-2xl shadow-sm p-2 space-y-0.5"
      aria-label="Operations sections"
    >
      {sections.map((s) => {
        const isActive = active?.key === s.key;
        return (
          <React.Fragment key={s.key}>
            <button
              type="button"
              onClick={() => setSection(s.key)}
              title={s.hint}
              aria-current={isActive ? "page" : undefined}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? "bg-primary-soft text-primary"
                  : "text-fg-muted hover:bg-surface-hover hover:text-fg"
              }`}
            >
              <s.Icon className="w-[18px] h-[18px] shrink-0" />
              <span className="flex-1 text-left">{s.label}</span>
              {isActive ? <span className="w-1.5 h-1.5 rounded-full bg-primary" /> : null}
            </button>
            {/* Areas can put its own views here (AreasNav, SUBNAV_SLOT). */}
            {isActive && s.key === "areas" ? <div id={SUBNAV_SLOT} /> : null}
          </React.Fragment>
        );
      })}
    </nav>
  );

  const main =
    active?.key === "areas" ? (
      <LockedScreen feature="planner" title="Areas" description="Areas, their projects, goals and tasks.">
        <AreasApp />
      </LockedScreen>
    ) : (
      <LockedScreen
        feature="budget"
        title="Personal Budget"
        description="Income, expenses and investments, month by month."
      >
        <BudgetApp />
      </LockedScreen>
    );

  return (
    <div className="w-screen flex-1 transition-colors duration-300">
      <Navbar user={user} onLogout={onLogout} />

      {/* Phones: the sections as a strip above the content, scrolling
          sideways when they do not fit. */}
      <div className="md:hidden px-3 pt-2 pb-3">
        <div className="flex gap-1 p-1 rounded-xl bg-surface border border-edge overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Operations sections">
          {sections.map((s) => {
            const isActive = active?.key === s.key;
            return (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSection(s.key)}
                className={`flex-1 shrink-0 inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive ? "bg-primary-soft text-primary" : "text-fg-muted hover:bg-surface-hover"
                }`}
              >
                <s.Icon className="w-4 h-4 shrink-0" />
                {s.short || s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full flex md:px-6 md:gap-4 pb-8">
        <aside className="hidden md:block w-[240px] shrink-0">
          <div className="sticky top-[5.5rem]">{nav}</div>
        </aside>
        <main className="flex-1 min-w-0">{main}</main>
      </div>
    </div>
  );
}

export default function OperationsPage() {
  const [user, setUser] = useState(null);
  const [hasMounted, setHasMounted] = useState(false);
  const router = useRouter();

  useEffect(() => {
    setHasMounted(true);
    const token = localStorage.getItem("accessToken");
    if (token && token.split(".").length === 3) {
      try {
        setUser(jwtDecode(token));
        return;
      } catch (error) {
        console.error("Error decoding token:", error);
        localStorage.removeItem("accessToken");
      }
    }
    router.replace("/");
  }, [router]);

  const handleLogout = () => {
    localStorage.removeItem("accessToken");
    localStorage.removeItem("userId");
    localStorage.removeItem("userName");
    setUser(null);
    router.replace("/");
  };

  if (!hasMounted || !user) return <BrandLoader screen />;

  return (
    <Suspense fallback={<BrandLoader screen />}>
      <OperationsInner user={user} onLogout={handleLogout} />
    </Suspense>
  );
}
