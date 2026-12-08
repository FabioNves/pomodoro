"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dateKey, goalDate, periodEnd, periodLabel, periodStart, shiftDate } from "@/lib/goals.mjs";

const control = "rounded-lg p-2 text-sm text-fg-muted hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-30 disabled:pointer-events-none";
const fullDate = (date) => goalDate(date).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const monthKey = (year, month) => `${year}-${String(month + 1).padStart(2, "0")}-01`;

/** A themed modal picker for a date, whole week, month or year. */
export default function CalendarPicker({ value, onChange, label = "Date", mode = "date", weekStartsOn = "monday", min, max, disabled = false, className = "" }) {
  const [open, setOpen] = useState(false);
  const display = value ? mode === "date" ? fullDate(value) : periodLabel(periodStart(value, mode, weekStartsOn), mode) : `Choose ${label.toLowerCase()}`;
  return <>
    <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen(true)} className={`flex w-full items-center justify-between gap-3 rounded-xl border border-edge bg-surface px-3 py-2 text-left text-sm text-fg hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40 ${className}`}>
      <span>{display}</span>
      <svg className="w-4 h-4 shrink-0 text-fg-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M16 3v4M8 3v4M3 11h18" /></svg>
    </button>
    {open && createPortal(<CalendarDialog value={value} label={label} mode={mode} weekStartsOn={weekStartsOn} min={min} max={max} onClose={() => setOpen(false)} onSelect={(date) => { onChange(date); setOpen(false); }} />, document.body)}
  </>;
}

function CalendarDialog({ value, label, mode, weekStartsOn, min, max, onClose, onSelect }) {
  const today = dateKey(new Date());
  const initial = value || (min && today < min ? min : max && today > max ? max : today);
  const [displayMonth, setDisplayMonth] = useState(initial.slice(0, 7) + "-01");
  const [view, setView] = useState(mode === "year" ? "years" : mode === "month" ? "months" : "days");
  const [focusDate, setFocusDate] = useState(null);
  const dialogRef = useRef(null);
  const year = goalDate(displayMonth).getFullYear();
  const month = goalDate(displayMonth).getMonth();
  const yearStart = Math.floor(year / 12) * 12;
  const allowed = (date) => (!min || date >= min) && (!max || date <= max);
  const available = (start, end) => (!min || end >= min) && (!max || start <= max);
  const selectedStart = value && (mode === "date" ? value : periodStart(value, mode, weekStartsOn));
  const selectedEnd = value && (mode === "date" ? value : periodEnd(selectedStart, mode));
  const gridStart = periodStart(displayMonth, "week", weekStartsOn);
  const dates = Array.from({ length: 42 }, (_, i) => shiftDate(gridStart, i));
  const header = view === "years" ? `${yearStart} – ${yearStart + 11}` : view === "months" ? String(year) : goalDate(displayMonth).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const select = (date) => onSelect(mode === "date" ? date : periodStart(date, mode, weekStartsOn));

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (focusDate) dialogRef.current?.querySelector(`[data-date="${focusDate}"]`)?.focus();
  }, [focusDate, displayMonth]);

  function navigate(direction) {
    const date = goalDate(displayMonth);
    if (view === "years") date.setFullYear(year + direction * 12);
    else if (view === "months") date.setFullYear(year + direction);
    else date.setMonth(month + direction);
    if (date.getFullYear() >= 1000 && date.getFullYear() <= 9999) setDisplayMonth(dateKey(date));
  }
  function moveFocus(e, date) {
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!(e.key in offsets)) return;
    e.preventDefault();
    const next = shiftDate(date, offsets[e.key]);
    if (!allowed(next)) return;
    setDisplayMonth(next.slice(0, 7) + "-01");
    setFocusDate(next);
  }
  const dayLabels = Array.from({ length: 7 }, (_, i) => goalDate(shiftDate(gridStart, i)).toLocaleDateString(undefined, { weekday: "short" }));
  return <dialog ref={dialogRef} aria-label={`Choose ${label.toLowerCase()}`} className="m-auto w-[calc(100%_-_2rem)] max-w-sm max-h-[90vh] overflow-y-auto rounded-2xl border border-edge bg-surface text-fg p-0 shadow-2xl backdrop:bg-black/50" onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") e.stopPropagation(); }} onClick={(e) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose();
  }}>
    <header className="flex items-center justify-between border-b border-edge px-4 py-3"><h3 className="font-semibold text-sm">Choose {label.toLowerCase()}</h3><button type="button" className={control} aria-label="Close calendar" onClick={onClose}>✕</button></header>
    <div className="p-4">
      <div className="flex items-center justify-between mb-3">
        <button type="button" className={control} aria-label={view === "years" ? "Previous years" : view === "months" ? "Previous year" : "Previous month"} onClick={() => navigate(-1)}>←</button>
        <button type="button" className={`${control} font-semibold text-fg`} disabled={view === "years"} onClick={() => setView(view === "days" ? "months" : "years")}>{header}</button>
        <button type="button" className={control} aria-label={view === "years" ? "Next years" : view === "months" ? "Next year" : "Next month"} onClick={() => navigate(1)}>→</button>
      </div>
      {view === "years" && <div className="grid grid-cols-3 gap-2">{Array.from({ length: 12 }, (_, i) => yearStart + i).map((y) => {
        const start = `${y}-01-01`;
        return <button type="button" key={y} disabled={y < 1000 || y > 9999 || !available(start, `${y}-12-31`)} aria-pressed={value?.slice(0, 4) === String(y)} className={`${control} py-3 ${value?.slice(0, 4) === String(y) ? "bg-primary-soft text-primary font-semibold" : ""}`} onClick={() => { if (mode === "year") select(start); else { setDisplayMonth(monthKey(y, month)); setView("months"); } }}>{y}</button>;
      })}</div>}
      {view === "months" && <div className="grid grid-cols-3 gap-2">{Array.from({ length: 12 }, (_, m) => {
        const start = monthKey(year, m);
        return <button type="button" key={m} disabled={!available(start, periodEnd(start, "month"))} aria-pressed={value?.slice(0, 7) === start.slice(0, 7)} className={`${control} py-3 ${value?.slice(0, 7) === start.slice(0, 7) ? "bg-primary-soft text-primary font-semibold" : ""}`} onClick={() => { if (mode === "month") select(start); else { setDisplayMonth(start); setView("days"); } }}>{goalDate(start).toLocaleDateString(undefined, { month: "short" })}</button>;
      })}</div>}
      {view === "days" && <>
        <div className="grid grid-cols-7 mb-1">{dayLabels.map((day) => <span key={day} className="text-center text-[11px] text-fg-subtle py-2">{day}</span>)}</div>
        <div className="grid grid-cols-7 gap-y-1">{dates.map((date) => {
          const selected = date >= selectedStart && date <= selectedEnd;
          return <button type="button" key={date} data-date={date} aria-label={fullDate(date)} aria-pressed={selected} aria-current={date === today ? "date" : undefined} disabled={!allowed(date)} onClick={() => select(date)} onKeyDown={(e) => moveFocus(e, date)} className={`h-10 rounded-lg text-sm focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-25 disabled:pointer-events-none ${selected ? "bg-primary text-primary-fg font-semibold" : "hover:bg-primary-soft hover:text-primary"} ${!selected && date.slice(0, 7) !== displayMonth.slice(0, 7) ? "text-fg-subtle" : ""} ${date === today && !selected ? "ring-1 ring-inset ring-primary font-semibold text-primary" : ""}`}>{goalDate(date).getDate()}</button>;
        })}</div>
        {mode === "week" && <p className="mt-3 text-xs text-fg-muted">Choose any day to select its whole week.</p>}
      </>}
    </div>
    <footer className="flex justify-between border-t border-edge px-4 py-3">
      <button type="button" className={`${control} text-primary font-medium`} disabled={!allowed(today)} onClick={() => select(today)}>{mode === "date" ? "Today" : `This ${mode}`}</button>
      <button type="button" className={control} onClick={onClose}>Cancel</button>
    </footer>
  </dialog>;
}
