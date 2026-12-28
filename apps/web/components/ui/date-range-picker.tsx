"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DatePeriod } from "@/lib/date-utils";
import { DATE_PRESETS, periodBounds, fmtDisplay } from "@/lib/date-utils";
export type { DatePeriod } from "@/lib/date-utils";
export { DATE_PRESETS, periodBounds, fmtDisplay } from "@/lib/date-utils";

/* ── helpers ────────────────────────────────────────── */

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAY_NAMES   = ["Su","Mo","Tu","We","Th","Fr","Sa"];

function parseYMD(s: string): Date | null {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/* ── CalendarPopup ──────────────────────────────────── */

interface CalendarPopupProps {
  value:     string;
  from:      string;
  to:        string;
  onSelect:  (ymd: string) => void;
  onClose:   () => void;
  compact?:  boolean;
  align?:    "left" | "right";
}

export function CalendarPopup({ value, from, to, onSelect, onClose, compact, align = "left" }: CalendarPopupProps) {
  const now      = new Date();
  const initDate = parseYMD(value) ?? now;
  const [viewYear,  setViewYear]  = useState(initDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initDate.getMonth());
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  function prevMonth() {
    if (viewMonth === 0) { setViewMonth(11); setViewYear(y => y - 1); }
    else setViewMonth(m => m - 1);
  }
  function nextMonth() {
    if (viewMonth === 11) { setViewMonth(0); setViewYear(y => y + 1); }
    else setViewMonth(m => m + 1);
  }

  const firstDow    = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const fromDate = parseYMD(from);
  const toDate   = parseYMD(to);

  const cells: (number | null)[] = [
    ...Array(firstDow).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  function dayState(day: number | null): "selected" | "range" | "range-edge" | "today" | "normal" | "empty" {
    if (!day) return "empty";
    const ymd = toYMD(new Date(viewYear, viewMonth, day));
    if (ymd === value) return "selected";
    if (ymd === from || ymd === to) return "range-edge";
    if (fromDate && toDate && new Date(viewYear, viewMonth, day) > fromDate && new Date(viewYear, viewMonth, day) < toDate) return "range";
    if (ymd === toYMD(now)) return "today";
    return "normal";
  }

  return (
    <div
      ref={ref}
      style={{
        position: "absolute", zIndex: 9999, top: "calc(100% + 6px)",
        ...(align === "right" ? { right: 0 } : { left: 0 }),
        background: "var(--th-input-bg)", border: "1px solid var(--th-border-2)",
        borderRadius: compact ? 10 : 14,
        padding: compact ? "10px 10px" : "16px 14px",
        boxShadow: "0 8px 32px rgba(13,28,42,0.15), 0 2px 8px rgba(13,28,42,0.08)",
        minWidth: compact ? 210 : 260,
        userSelect: "none",
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Month nav */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: compact ? 8 : 12 }}>
        <button
          onClick={prevMonth}
          style={{ background: "none", border: "none", cursor: "pointer", color: "var(--th-text-dim)", padding: "2px 4px", borderRadius: 6, lineHeight: 1 }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--th-text)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--th-text-dim)")}
        >
          <ChevronLeft size={compact ? 13 : 15} />
        </button>
        <span style={{ fontSize: compact ? 11 : 13, fontWeight: 700, color: "var(--th-text)" }}>
          {MONTH_NAMES[viewMonth]} {viewYear}
        </span>
        <button
          onClick={nextMonth}
          style={{ background: "none", border: "none", cursor: "pointer", color: "var(--th-text-dim)", padding: "2px 4px", borderRadius: 6, lineHeight: 1 }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--th-text)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--th-text-dim)")}
        >
          <ChevronRight size={compact ? 13 : 15} />
        </button>
      </div>

      {/* Day-of-week headers */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: compact ? 1 : 2, marginBottom: compact ? 2 : 4 }}>
        {DAY_NAMES.map((d) => (
          <div key={d} style={{ textAlign: "center", fontSize: 9, fontWeight: 700, color: "var(--th-text-muted)", paddingBottom: compact ? 2 : 4 }}>{d}</div>
        ))}
      </div>

      {/* Day grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: compact ? 1 : 2 }}>
        {cells.map((day, i) => {
          if (!day) return <div key={i} />;
          const state = dayState(day);
          const ymd = toYMD(new Date(viewYear, viewMonth, day));
          const isSelected  = state === "selected" || state === "range-edge";
          const isRange     = state === "range";
          const isToday     = state === "today";
          return (
            <button
              key={i}
              onClick={() => { onSelect(ymd); onClose(); }}
              style={{
                width: "100%", aspectRatio: "1", border: "none", borderRadius: compact ? 5 : 7,
                fontSize: compact ? 10 : 12, fontWeight: isSelected ? 700 : 400,
                cursor: "pointer",
                transition: "background 0.1s, color 0.1s",
                background: isSelected ? "#307DC0"
                           : isRange    ? "rgba(48,125,192,0.15)"
                           : "transparent",
                color: isSelected ? "#fff"
                     : isToday    ? "#307DC0"
                     : isRange    ? "var(--th-text)"
                     : "var(--th-text-dim)",
                outline: isToday && !isSelected ? "1px solid rgba(48,125,192,0.4)" : "none",
              }}
              onMouseEnter={(e) => {
                if (!isSelected) e.currentTarget.style.background = "rgba(48,125,192,0.25)";
              }}
              onMouseLeave={(e) => {
                if (!isSelected) {
                  e.currentTarget.style.background = isRange ? "rgba(48,125,192,0.15)" : "transparent";
                }
              }}
            >
              {day}
            </button>
          );
        })}
      </div>

      {/* Today shortcut */}
      <div style={{ marginTop: compact ? 8 : 12, borderTop: "1px solid var(--th-border)", paddingTop: compact ? 7 : 10, textAlign: "center" }}>
        <button
          onClick={() => { onSelect(toYMD(now)); onClose(); }}
          style={{
            background: "none", border: "none", cursor: "pointer",
            fontSize: compact ? 10 : 11, fontWeight: 600, color: "#307DC0",
            letterSpacing: "0.03em",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "#78ABD6")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "#307DC0")}
        >
          Today
        </button>
      </div>
    </div>
  );
}

/* ── DateField (the clickable from/to input) ────────── */

interface DateFieldProps {
  label:    string;
  value:    string;
  from:     string;
  to:       string;
  onChange: (v: string) => void;
}

function DateField({ label, value, from, to, onChange }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <div style={{ position: "relative" }}>
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          display: "flex", alignItems: "center", gap: 7,
          padding: "6px 12px", borderRadius: 9,
          background: "var(--th-input-bg)",
          border: `1px solid ${open ? "rgba(48,125,192,0.5)" : "var(--th-border-2)"}`,
          boxShadow: open ? "0 0 0 1px rgba(48,125,192,0.15)" : "none",
          cursor: "pointer", whiteSpace: "nowrap",
          transition: "all 0.15s",
        }}
      >
        <span style={{ fontSize: 9, fontWeight: 700, color: "var(--th-text-muted)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
          {label}
        </span>
        <span style={{ width: 1, height: 12, background: "var(--th-border)", flexShrink: 0 }} />
        <span style={{ fontSize: 12, fontWeight: 500, color: value ? "var(--th-text)" : "var(--th-text-dim)" }}>
          {value ? fmtDisplay(value) : "Pick date"}
        </span>
        <Calendar size={11} style={{ color: "var(--th-text-dim)", flexShrink: 0 }} />
      </button>

      {open && (
        <CalendarPopup
          value={value}
          from={from}
          to={to}
          onSelect={onChange}
          onClose={close}
        />
      )}
    </div>
  );
}

/* ── Main component ─────────────────────────────────── */

interface Props {
  period:       DatePeriod;
  customFrom:   string;
  customTo:     string;
  onPeriod:     (p: DatePeriod) => void;
  onCustomFrom: (v: string) => void;
  onCustomTo:   (v: string) => void;
  /** Highlight color for the active preset. Defaults to #307DC0 (blue). */
  activeColor?: string;
}

/* ── SingleDateInput — styled trigger + same CalendarPopup ─── */

interface SingleDateInputProps {
  value:      string;           // YYYY-MM-DD or ""
  onChange:   (ymd: string) => void;
  disabled?:  boolean;
  className?: string;           // applied to the trigger button
  placeholder?: string;
}

export function SingleDateInput({ value, onChange, disabled, className, placeholder = "Pick date" }: SingleDateInputProps) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  const display = value ? fmtDisplay(value) : placeholder;

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => { if (!disabled) setOpen((o) => !o); }}
        disabled={disabled}
        className={cn(
          "w-full text-left",
          !value && "text-[#475569]",
          className,
        )}
      >
        {display}
      </button>
      {open && (
        <CalendarPopup
          value={value}
          from=""
          to=""
          onSelect={(ymd) => { onChange(ymd); }}
          onClose={close}
          compact
          align="right"
        />
      )}
    </div>
  );
}

export default function DateRangePicker({
  period, customFrom, customTo,
  onPeriod, onCustomFrom, onCustomTo,
  activeColor = "#307DC0",
}: Props) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {/* Preset pills */}
      <div style={{
        display: "flex", borderRadius: 10, overflow: "hidden",
        border: "1px solid var(--th-border)",
        width: "fit-content",
      }}>
        {DATE_PRESETS.map((p, i) => (
          <button
            key={p.value}
            onClick={() => onPeriod(p.value)}
            style={{
              padding: "6px 11px", fontSize: 11, fontWeight: 600,
              cursor: "pointer", border: "none",
              borderRight: i < DATE_PRESETS.length - 1
                ? "1px solid var(--th-border)"
                : "none",
              borderRadius: i === 0 ? "6px 0 0 6px" : i === DATE_PRESETS.length - 1 ? "0 6px 6px 0" : 0,
              transition: "background 0.15s, color 0.15s",
              whiteSpace: "nowrap",
              background: period === p.value ? `${activeColor}22` : "transparent",
              color:      period === p.value ? activeColor : "var(--th-text-dim)",
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Custom date range */}
      {period === "custom" && (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <DateField
            label="From"
            value={customFrom}
            from={customFrom}
            to={customTo}
            onChange={onCustomFrom}
          />
          <span style={{ fontSize: 11, color: "var(--th-text-dim)" }}>→</span>
          <DateField
            label="To"
            value={customTo}
            from={customFrom}
            to={customTo}
            onChange={onCustomTo}
          />
        </div>
      )}
    </div>
  );
}
