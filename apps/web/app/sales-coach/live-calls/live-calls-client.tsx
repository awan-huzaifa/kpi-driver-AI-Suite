"use client";

import React, { useState, useMemo, useEffect, useTransition, useCallback, useRef } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Phone, PhoneIncoming, PhoneOutgoing, ExternalLink, X,
  TrendingUp, TrendingDown, ChevronDown, Search, ChevronRight,
  Mic, Target, Clock, Calendar, Download, Flag, Volume2, VolumeX,
} from "lucide-react";
import { submitDispute } from "@/app/actions/sales-coach/disputes";
import { getDisputeCategories } from "@/lib/sales-coach/dispute-constants";
import AudioPlayer from "@/components/ui/AudioPlayer";
import { Select, SelectTrigger, SelectContent, SelectItem } from "@/components/ui/select";
import { MultiSelect } from "@/components/ui/multi-select";
import { Badge } from "@/components/ui/badge";
import DateRangePicker, { periodBounds, type DatePeriod } from "@/components/ui/date-range-picker";
import { ExportModal, type ColDef } from "@/components/ui/export-modal";
import type { AccessRole } from "@/types/database";

/* ── Types ──────────────────────────────────────────────────────── */

// ── V2 evaluation shape ───────────────────────────────────────────
interface CriterionResult {
  id: string; weight: number;
  band: "mastery" | "proficient" | "developing" | "fail";
  earned: number; na: boolean; na_reason: string | null;
  evidence: { speaker: string; t: string; quote: string }[];
}
interface PenaltyV2  { code: string;  points: number; flag: string;  evidence: string; }
interface CoachingV2 { worked: string; fix: string;   try_this_line: string; }
// ── V1 evaluation shape (kept for backward compat with old calls) ─
interface CoachingAction  { type: "behavioral" | "tactical" | "strategic"; action: string; }
interface EvidenceSnippet { quote: string; why_it_matters: string; }
interface PenaltyV1       { type: string; points: number; reason: string; evidence: string; }

interface Evaluation {
  // ── Fields present in both V1 and V2 ──
  rubric_version?: string | null;
  score_band?:     string | null;
  meta?: { call_id?: string | null; lead_id?: string | null; call_date?: string | null; lead_source?: string | null; known_outcome?: string | null; };
  // ── V2-only fields ──
  from_block?:       string | null;
  to_block?:         string | null;
  tw_applied?:       boolean;
  disposition_match?: boolean;
  core_score?:       number | null;
  from_score?:       number | null;
  to_score?:         number | null;
  raw_score?:        number | null;
  critical_miss?:    { applied: boolean; block: string | null; deduction: number } | null;
  criteria?:         CriterionResult[];
  metrics?:          { talk_ratio: number | null; longest_monologue_s: number | null; open_questions: number | null; interruptions: number | null; silence_after_number_s: number | null; known_info_reasked: number | null; } | null;
  coaching?:         CoachingV2 | null;
  call_summary?:     string | null;
  penalties?:        (PenaltyV2 | PenaltyV1)[];
  auto_fail?:        { code: string; evidence: string } | null;
  flags?:            string[];
  // ── V1-only fields (old calls) ──
  reason?:                string | null;
  call_type?:             string | null;
  opportunity_level?:     "low" | "medium" | "high" | null;
  category_scores?:       Record<string, number> | null;
  strengths?:             string[];
  missed_opportunities?:  string[];
  coaching_actions?:      CoachingAction[];
  score_reasoning?:       string | null;
  evidence_snippets?:     EvidenceSnippet[];
  confidence?:            number | null;
  manager_review_needed?: boolean;
}

const FROM_NAMES: Record<string, string> = {
  S01:"Cold Engagement", S02:"Intent Diagnosis", S03:"AI Continuity",
  S04:"Follow-Up Continuity", S05:"Appointment Reinforcement", S06:"No-Show Recovery",
  S07:"Trigger Probe", S08:"Silence Diagnosis", S09:"Expectation Re-Test",
  S10:"Trust Repair", S11:"Cancellation Diagnosis", S12:"Decision Map",
  S13:"Expectation Testing", S14:"Blocker Diagnosis", S15:"Terms Walkthrough",
  S16:"Escalation Discipline", S17:"Evidence-Based Re-Trade", S18:"Relationship Expansion",
};
const TO_NAMES: Record<string, string> = {
  TW:"Decision-Maker Route", T1:"Handoff Execution", T2:"Defined Next Step",
  T3:"Nurture Agreement", T4:"Clean Exit", T5:"Offer Delivery",
  T6:"Concession Discipline", T7:"Commitment Lock", T8:"Retention",
};

function bandStyle(band: string) {
  switch (band) {
    case "mastery":    return { color: "#43B749", bg: "rgba(67,183,73,0.12)",   border: "rgba(67,183,73,0.25)"   };
    case "proficient": return { color: "#307DC0", bg: "rgba(48,125,192,0.12)",  border: "rgba(48,125,192,0.25)"  };
    case "developing": return { color: "#FCAF17", bg: "rgba(252,175,23,0.12)",  border: "rgba(252,175,23,0.25)"  };
    default:           return { color: "#ED1F24", bg: "rgba(237,31,36,0.12)",   border: "rgba(237,31,36,0.25)"   };
  }
}

interface LiveCall {
  id:            string;
  user_id:       string;
  company_id:    string;
  contact_name:  string | null;
  contact_phone: string | null;
  agent_phone:   string;
  direction:     "inbound" | "outbound";
  duration_sec:  number;
  call_stage:    string | null;
  scorable:      boolean;
  score:         number | null;
  call_result:   string | null;
  transcript?:   string | null;
  recording_url: string | null;
  crm_link:      string | null;
  cost_usd:      number;
  evaluation:    Evaluation | null;
  created_at:    string;
  agent:         { full_name: string | null; agent_type: string; access_role: string } | null;
}

export interface InitialFilters {
  period:      string;
  customFrom:  string;
  customTo:    string;
  direction:   string;
  duration:    string;
  role:        string;
  scorable:    string;
  company:     string;
  agentIds:    string[];
  search:      string;
}

interface Props {
  calls:                 LiveCall[];
  totalCalls:            number;
  filteredCount:         number;
  scorableCount:         number;
  avgScore:              number | null;
  page:                  number;
  pageSize:              number;
  agents:                { value: string; label: string; agentType: string }[];
  companies:             { id: string; name: string }[];
  initialFilters:        InitialFilters;
  accessRole:            AccessRole;
  showCost?:             boolean;
  currentUserId?:        string;
  disputedCallMap?:      Record<string, string>;
}

/* ── Helpers ─────────────────────────────────────────────────────── */

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}
function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function scoreColor(s: number | null): { color: string; rgb: string; bg: string } {
  if (s === null) return { color: "#475569", rgb: "71,85,105", bg: "rgba(71,85,105,0.1)" };
  if (s >= 80) return { color: "#43B749", rgb: "67,183,73",  bg: "rgba(67,183,73,0.1)"  };
  if (s >= 60) return { color: "#307DC0", rgb: "48,125,192", bg: "rgba(48,125,192,0.1)" };
  if (s >= 40) return { color: "#FCAF17", rgb: "252,175,23", bg: "rgba(252,175,23,0.1)" };
  return           { color: "#ED1F24", rgb: "237,31,36",  bg: "rgba(237,31,36,0.1)"  };
}

function resultStyle(r: string | null) {
  if (!r) return { color: "#64748b", bg: "rgba(100,116,139,0.08)" };
  const l = r.toLowerCase();
  if (l.includes("book") || l.includes("converted") || l.includes("signed"))
    return { color: "#43B749", bg: "rgba(67,183,73,0.1)" };
  if (l.includes("not") || l.includes("disqualif"))
    return { color: "#ED1F24", bg: "rgba(237,31,36,0.1)" };
  if (l.includes("follow") || l.includes("nurture"))
    return { color: "#FCAF17", bg: "rgba(252,175,23,0.1)" };
  return { color: "#64748b", bg: "rgba(100,116,139,0.08)" };
}

function initials(name: string) {
  return name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
}

/* ── Filter constants ────────────────────────────────────────────── */

const DIRECTIONS   = [{ value: "all", label: "All" }, { value: "inbound", label: "Inbound" }, { value: "outbound", label: "Outbound" }] as const;
const DURATIONS    = [{ value: "all", label: "Any" }, { value: "1", label: "1+ Min" }, { value: "2", label: "2+ Min" }, { value: "5", label: "5+ Min" }, { value: "10", label: "10+ Min" }, { value: "15", label: "15+ Min" }] as const;
const ROLES        = [{ value: "all", label: "All Roles" }, { value: "fus", label: "FUS" }, { value: "acq", label: "ACQ" }, { value: "tc", label: "TC" }, { value: "cc", label: "CC" }, { value: "dispo", label: "DISPO" }, { value: "dispo_fus", label: "DISPO FUS" }, { value: "tca", label: "TCA" }, { value: "none", label: "None" }] as const;
const SCORABLE_OPTS = [{ value: "scorable", label: "Scorable Only" }, { value: "all", label: "All Calls" }] as const;

function meetsMinDuration(sec: number, min: string) {
  if (min === "all") return true;
  return sec >= Number(min) * 60;
}

/* ── CATEGORY MAX ─────────────────────────────────────────────────── */

const CATEGORY_MAX: Record<string, number> = {
  "Rapport & Communication Quality": 15, "Qualification Completeness": 25,
  "Motivation Discovery Depth": 15, "Conversation Control & Structure": 10,
  "Objection Handling": 15, "Scheduling / Next Step Execution": 15, "Compliance & Guardrails": 5,
  "Rapport, Trust & Authority": 5, "Strategic Discovery & Deal Understanding": 20,
  "Motivation & Pain Extraction": 20, "Deal Control & Framing": 10,
  "Offer Strategy & Positioning": 15, "Objection Handling (Advanced)": 10,
  "Deal Advancement Decision Quality": 10, "Closing / Commitment Execution": 15,
};

/* ── Detail Modal ────────────────────────────────────────────────── */

function DetailModal({ call, onClose, currentUserId, localDisputeMap, onDisputeClick }: {
  call: LiveCall;
  onClose: () => void;
  currentUserId?: string;
  localDisputeMap?: Record<string, string>;
  onDisputeClick?: () => void;
}) {
  const [showTranscript, setShowTranscript] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [speaking,         setSpeaking]         = useState(false);
  const [activeWordIndex,  setActiveWordIndex]  = useState(-1);
  const wordIdxRef = useRef(0);
  const ev = call.evaluation;
  const sc = scoreColor(call.score);

  useEffect(() => () => { window.speechSynthesis.cancel(); }, []);

  async function handleTranscriptToggle() {
    if (!showTranscript && transcript === null) {
      setTranscriptLoading(true);
      try {
        const res = await fetch(`/api/calls/${call.id}/transcript`);
        const json = await res.json();
        setTranscript(json.transcript ?? "");
      } catch { setTranscript(""); }
      finally { setTranscriptLoading(false); }
    }
    setShowTranscript(v => !v);
  }

  return (
    <AnimatePresence>
      <motion.div
        key="overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        style={{
          position: "fixed", top: 0, right: 0, bottom: 0, left: 248, zIndex: 50,
          background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)",
          display: "flex", alignItems: "flex-start", justifyContent: "center",
          padding: "60px 24px 24px",
        }}
      >
        <motion.div
          key="modal"
          initial={{ opacity: 0, y: 24, scale: 0.97 }}
          animate={{ opacity: 1, y: 0,  scale: 1    }}
          exit={{   opacity: 0, y: 24, scale: 0.97 }}
          transition={{ duration: 0.26, ease: [0.25, 0.46, 0.45, 0.94] }}
          onClick={(e) => e.stopPropagation()}
          style={{
            width: "100%", maxWidth: 900, maxHeight: "calc(100vh - 104px)",
            display: "flex", flexDirection: "column",
            background: "#070f1a",
            border: "1px solid rgba(48,125,192,0.2)",
            borderRadius: 22,
            boxShadow: "0 40px 100px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.04)",
            overflow: "hidden",
          }}
        >
          {/* ── Modal header ── */}
          <div style={{
            padding: "20px 24px",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
            background: "linear-gradient(180deg, rgba(48,125,192,0.07) 0%, transparent 100%)",
            flexShrink: 0,
          }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>

              {/* Left: contact + meta */}
              <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
                {/* Score circle */}
                <div style={{
                  width: 56, height: 56, borderRadius: 16, flexShrink: 0,
                  background: sc.bg, border: `2px solid ${sc.color}`,
                  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                  boxShadow: `0 0 20px rgba(${sc.rgb},0.2)`,
                }}>
                  {call.score !== null ? (
                    <>
                      <span style={{ fontSize: 18, fontWeight: 900, color: sc.color, lineHeight: 1 }}>{call.score}</span>
                      <span style={{ fontSize: 9, color: sc.color, opacity: 0.7, fontWeight: 600 }}>/100</span>
                    </>
                  ) : (
                    <span style={{ fontSize: 10, color: "#475569", fontWeight: 600 }}>N/A</span>
                  )}
                </div>

                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <h2 style={{ fontSize: 16, fontWeight: 800, color: "#fff", margin: 0, letterSpacing: "-0.01em" }}>
                      {call.contact_name ?? "Unknown Contact"}
                    </h2>
                    {/* Direction badge */}
                    <span style={{
                      display: "flex", alignItems: "center", gap: 4,
                      fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6,
                      ...(call.direction === "outbound"
                        ? { color: "#43B749", background: "rgba(67,183,73,0.12)", border: "1px solid rgba(67,183,73,0.2)" }
                        : { color: "#307DC0", background: "rgba(48,125,192,0.12)", border: "1px solid rgba(48,125,192,0.2)" }),
                    }}>
                      {call.direction === "outbound" ? <PhoneOutgoing size={9} /> : <PhoneIncoming size={9} />}
                      {call.direction.toUpperCase()}
                    </span>
                    {ev?.score_band && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, color: "#78ABD6", background: "rgba(48,125,192,0.1)", border: "1px solid rgba(48,125,192,0.15)" }}>
                        {ev.score_band}
                      </span>
                    )}
                    {ev?.manager_review_needed && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, color: "#ED1F24", background: "rgba(237,31,36,0.1)", border: "1px solid rgba(237,31,36,0.2)" }}>
                        Manager Review
                      </span>
                    )}
                    {ev?.auto_fail && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, color: "#ED1F24", background: "rgba(237,31,36,0.1)", border: "1px solid rgba(237,31,36,0.2)" }}>
                        AUTO-FAIL · {ev.auto_fail.code}
                      </span>
                    )}
                    {ev?.flags?.includes("CRITICAL_MISS") && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, color: "#FCAF17", background: "rgba(252,175,23,0.1)", border: "1px solid rgba(252,175,23,0.2)" }}>
                        Critical Miss
                      </span>
                    )}
                    {ev?.flags?.includes("DISPOSITION_MISMATCH") && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, color: "#FCAF17", background: "rgba(252,175,23,0.1)", border: "1px solid rgba(252,175,23,0.2)" }}>
                        Disposition Mismatch
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                    {[
                      { icon: Phone,    val: call.contact_phone ?? "—"              },
                      { icon: Clock,    val: fmtDuration(call.duration_sec)          },
                      { icon: Calendar, val: `${fmtDate(call.created_at)} · ${fmtTime(call.created_at)}` },
                      { icon: Mic,      val: call.agent?.full_name ?? call.agent_phone },
                      ...(call.agent_phone ? [{ icon: Phone, val: `Agent: ${call.agent_phone}` }] : []),
                    ].map(({ icon: Icon, val }) => (
                      <span key={val} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "#475569" }}>
                        <Icon size={10} />
                        {val}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: actions */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                {call.crm_link && (
                  <a href={call.crm_link} target="_blank" rel="noopener noreferrer" style={{
                    display: "flex", alignItems: "center", gap: 5,
                    fontSize: 12, fontWeight: 600, color: "#307DC0", textDecoration: "none",
                    background: "rgba(48,125,192,0.1)", border: "1px solid rgba(48,125,192,0.2)",
                    padding: "6px 12px", borderRadius: 9,
                  }}>
                    <ExternalLink size={12} /> CRM
                  </a>
                )}
                {/* Dispute button — own scorable calls within 7 days */}
                {call.user_id === currentUserId && call.scorable && (() => {
                  const existing = localDisputeMap?.[call.id];
                  const withinWindow = (Date.now() - new Date(call.created_at).getTime()) < 7 * 24 * 60 * 60 * 1000;
                  if (!withinWindow && !existing) return null;
                  if (existing) return (
                    <span style={{
                      display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11,
                      fontWeight: 700, padding: "5px 10px", borderRadius: 8,
                      color: existing === "pending" ? "#FCAF17" : existing === "accepted" ? "#43B749" : "#ED1F24",
                      background: existing === "pending" ? "rgba(252,175,23,0.1)" : existing === "accepted" ? "rgba(67,183,73,0.1)" : "rgba(237,31,36,0.1)",
                      border: `1px solid ${existing === "pending" ? "rgba(252,175,23,0.3)" : existing === "accepted" ? "rgba(67,183,73,0.3)" : "rgba(237,31,36,0.3)"}`,
                    }}>
                      <Flag size={10} /> Disputed ({existing})
                    </span>
                  );
                  return (
                    <button onClick={onDisputeClick} style={{
                      display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600,
                      color: "#FCAF17", background: "rgba(252,175,23,0.08)", border: "1px solid rgba(252,175,23,0.25)",
                      padding: "6px 12px", borderRadius: 9, cursor: "pointer",
                    }}>
                      <Flag size={12} /> Dispute
                    </button>
                  );
                })()}
                <button onClick={onClose} style={{
                  width: 32, height: 32, borderRadius: 9, flexShrink: 0,
                  background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)",
                  cursor: "pointer", color: "#475569",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  transition: "background 0.15s, color 0.15s",
                }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.1)"; e.currentTarget.style.color = "#fff"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.05)"; e.currentTarget.style.color = "#475569"; }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {/* Recording */}
            {call.recording_url && (
              <div style={{ marginTop: 14 }}>
                <AudioPlayer url={call.recording_url} />
              </div>
            )}
          </div>

          {/* ── Modal body ── */}
          <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px", display: "flex", flexDirection: "column", gap: 20 }}>

            {/* Meta pills row — always visible */}
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.12 }}
              style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {/* Top row: compact fields */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                {[
                  { label: "Stage",      value: call.call_stage  ?? "—" },
                  { label: "Agent Type", value: call.agent?.agent_type
                      ? call.agent.agent_type === "none"
                        ? (call.agent.access_role === "admin" || call.agent.access_role === "super_admin" ? "Admin" : "User")
                        : call.agent.agent_type === "dispo_fus" ? "DISPO FUS" : call.agent.agent_type.toUpperCase()
                      : "—" },
                  // V2 fields
                  ...(ev?.from_block ? [
                    { label: "FROM Block", value: `${ev.from_block} · ${FROM_NAMES[ev.from_block] ?? ""}` },
                    { label: "TO Block",   value: ev.to_block ? `${ev.to_block} · ${TO_NAMES[ev.to_block] ?? ""}` : "—" },
                    { label: "Score Band", value: ev.score_band ?? "—" },
                  ] : [
                    // V1 fallback
                    { label: "Opportunity", value: ev?.opportunity_level ?? "—" },
                    { label: "Call Type",   value: ev?.call_type         ?? "—" },
                    { label: "Confidence",  value: ev?.confidence != null ? `${Math.round(ev.confidence * 100)}%` : "—" },
                  ]),
                ].map(({ label, value }) => (
                  <div key={label} style={{
                    padding: "10px 14px", borderRadius: 12,
                    background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)",
                  }}>
                    <p style={{ fontSize: 9, fontWeight: 700, color: "#334155", textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 4px" }}>{label}</p>
                    <p style={{ fontSize: 12, fontWeight: 600, color: "#e2e8f0", margin: 0 }}>{value}</p>
                  </div>
                ))}
              </div>
              {/* Result — full width row so long text doesn't distort the grid */}
              {call.call_result && (
                <div style={{
                  padding: "10px 14px", borderRadius: 12,
                  background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)",
                }}>
                  <p style={{ fontSize: 9, fontWeight: 700, color: "#334155", textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 4px" }}>Result</p>
                  <p style={{ fontSize: 12, fontWeight: 600, color: "#e2e8f0", margin: 0, lineHeight: 1.6 }}>{call.call_result}</p>
                </div>
              )}
            </motion.div>

            {/* V2 — Score breakdown bar */}
            {call.scorable && ev?.core_score != null && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.16 }}>
                <SectionHeader icon={Target} label="Score Breakdown" color="#307DC0" />
                <div style={{ display: "grid", gridTemplateColumns: "3fr 1fr 1fr", gap: 8, marginTop: 10, alignItems: "end" }}>
                  {[
                    { label: "Agent Core", score: ev.core_score, max: 60 },
                    { label: "FROM",       score: ev.from_score ?? 0, max: ev.tw_applied ? 0 : 20 },
                    { label: ev.tw_applied ? "DM Route (TW)" : "TO", score: ev.to_score ?? 0, max: ev.tw_applied ? 40 : 20 },
                  ].filter(s => s.max > 0).map(({ label, score, max }) => {
                    const pct = Math.min(100, Math.round(((score ?? 0) / max) * 100));
                    const sc2 = scoreColor(pct);
                    return (
                      <div key={label}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                          <span style={{ fontSize: 10, fontWeight: 600, color: "#94a3b8" }}>{label}</span>
                          <span style={{ fontSize: 12, fontWeight: 800, color: sc2.color, fontVariantNumeric: "tabular-nums" }}>
                            {(score ?? 0).toFixed(1)}<span style={{ color: "#334155", fontWeight: 400 }}>/{max}</span>
                          </span>
                        </div>
                        <div style={{ height: 5, borderRadius: 99, background: "rgba(255,255,255,0.05)", overflow: "hidden" }}>
                          <motion.div
                            initial={{ width: 0 }} animate={{ width: `${pct}%` }}
                            transition={{ duration: 0.7, ease: "easeOut" }}
                            style={{ height: "100%", borderRadius: 99, background: `linear-gradient(90deg, ${sc2.color}, rgba(${sc2.rgb},0.5))` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* Not scorable notice */}
            {!call.scorable && (
              <div style={{ padding: "12px 16px", borderRadius: 12, background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
                <p style={{ fontSize: 12, color: "#475569", margin: 0 }}>{ev?.reason ?? "This call was not scored."}</p>
              </div>
            )}

            {/* V2 — Criteria breakdown */}
            {call.scorable && (ev?.criteria?.length ?? 0) > 0 && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.22 }}>
                <SectionHeader icon={Target} label="Criteria" color="#307DC0" />
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                  {ev!.criteria!.map((c) => {
                    const bs = c.na ? { color: "#475569", bg: "rgba(71,85,105,0.1)", border: "rgba(71,85,105,0.2)" } : bandStyle(c.band);
                    const pct = c.na ? 0 : Math.min(100, Math.round((c.earned / c.weight) * 100));
                    const sc2 = scoreColor(pct);
                    return (
                      <div key={c.id} style={{
                        padding: "9px 12px", borderRadius: 10,
                        background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)",
                        display: "flex", alignItems: "center", gap: 10,
                      }}>
                        <span style={{
                          fontSize: 10, fontWeight: 800, padding: "2px 7px", borderRadius: 5, flexShrink: 0,
                          fontVariantNumeric: "tabular-nums", letterSpacing: "0.04em",
                          color: bs.color, background: bs.bg, border: `1px solid ${bs.border}`,
                        }}>
                          {c.id}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                            <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 500, textTransform: "capitalize" }}>
                              {c.na ? "N/A" : c.band}
                            </span>
                            <span style={{ fontSize: 11, fontWeight: 700, color: c.na ? "#334155" : sc2.color, fontVariantNumeric: "tabular-nums" }}>
                              {c.na ? "—" : `${c.earned.toFixed(1)}/${c.weight}`}
                            </span>
                          </div>
                          {!c.na && (
                            <div style={{ height: 3, borderRadius: 99, background: "rgba(255,255,255,0.04)", overflow: "hidden", marginBottom: c.evidence?.[0] ? 6 : 0 }}>
                              <div style={{ width: `${pct}%`, height: "100%", borderRadius: 99, background: sc2.color, transition: "width 0.6s ease" }} />
                            </div>
                          )}
                          {c.evidence?.[0] && (
                            <span style={{ fontSize: 10, color: "#475569", lineHeight: 1.5, display: "block" }}>
                              "{c.evidence[0].quote}"
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* V2 — Coaching */}
            {call.scorable && ev?.coaching && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.30 }}>
                <SectionHeader icon={Mic} label="Coaching Actions" color="#94a3b8" />
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginTop: 10 }}>
                  {[
                    { tag: "Worked",        color: "#43B749", bg: "rgba(67,183,73,0.08)",   border: "rgba(67,183,73,0.2)",   text: ev.coaching.worked        },
                    { tag: "Fix",           color: "#ED1F24", bg: "rgba(237,31,36,0.08)",   border: "rgba(237,31,36,0.2)",   text: ev.coaching.fix           },
                    { tag: "Try This Line", color: "#307DC0", bg: "rgba(48,125,192,0.08)",  border: "rgba(48,125,192,0.2)",  text: ev.coaching.try_this_line },
                  ].map(({ tag, color, bg, border, text }) => text && (
                    <div key={tag} style={{ padding: "12px 14px", borderRadius: 12, display: "flex", flexDirection: "column", gap: 8, background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)" }}>
                      <span style={{ fontSize: 9, fontWeight: 800, padding: "2px 8px", borderRadius: 5, alignSelf: "flex-start", textTransform: "uppercase", letterSpacing: "0.07em", color, background: bg, border: `1px solid ${border}` }}>
                        {tag}
                      </span>
                      <span style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.6 }}>
                        {tag === "Try This Line" ? <em>"{text}"</em> : text}
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* V2 — Behavioral / Tactical / Strategic */}
            {call.scorable && ev?.from_block && (ev?.coaching_actions?.length ?? 0) > 0 && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.34 }}>
                <SectionHeader icon={Target} label="Action Breakdown" color="#94a3b8" />
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginTop: 10 }}>
                  {ev!.coaching_actions!.map((a, i) => {
                    const tc = a.type === "behavioral" ? { color: "#307DC0", bg: "rgba(48,125,192,0.08)", border: "rgba(48,125,192,0.2)" }
                             : a.type === "tactical"   ? { color: "#FCAF17", bg: "rgba(252,175,23,0.06)",  border: "rgba(252,175,23,0.2)"  }
                             :                           { color: "#43B749", bg: "rgba(67,183,73,0.06)",   border: "rgba(67,183,73,0.2)"   };
                    return (
                      <div key={i} style={{ padding: "12px 14px", borderRadius: 12, display: "flex", flexDirection: "column", gap: 8, background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)" }}>
                        <span style={{ fontSize: 9, fontWeight: 800, padding: "2px 8px", borderRadius: 5, alignSelf: "flex-start", textTransform: "uppercase", letterSpacing: "0.07em", color: tc.color, background: tc.bg, border: `1px solid ${tc.border}` }}>
                          {a.type}
                        </span>
                        <span style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.6 }}>{a.action}</span>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* Penalties — handle both V1 and V2 shapes */}
            {call.scorable && (ev?.penalties?.length ?? 0) > 0 && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.36 }}>
                <SectionHeader label="Penalties" color="#ED1F24" />
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                  {ev!.penalties!.map((p, i) => {
                    const isV2 = "code" in p;
                    const pAny = p as unknown as Record<string, string | number>;
                    const label = isV2 ? String(pAny.code  ?? "") : String(pAny.type   ?? "");
                    const desc  = isV2 ? String(pAny.flag  ?? "") : String(pAny.reason ?? "");
                    return (
                      <div key={i} style={{
                        display: "flex", alignItems: "flex-start", gap: 10,
                        padding: "10px 14px", borderRadius: 10,
                        background: "rgba(237,31,36,0.04)", border: "1px solid rgba(237,31,36,0.12)",
                      }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: "#ED1F24", background: "rgba(237,31,36,0.12)", borderRadius: 6, padding: "2px 7px", flexShrink: 0 }}>
                          −{Math.abs(p.points)}pts
                        </span>
                        <span style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.6 }}>
                          <strong style={{ color: "#cbd5e1" }}>{label}</strong>{desc ? ` — ${desc}` : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* V1 fallback — Score Reasoning */}
            {ev?.score_reasoning && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.40 }}
                style={{ padding: "14px 16px", borderRadius: 12, background: "rgba(48,125,192,0.04)", border: "1px solid rgba(48,125,192,0.1)" }}>
                <p style={{ fontSize: 10, fontWeight: 700, color: "#307DC0", textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 6px" }}>Score Reasoning</p>
                <p style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.7, margin: 0, fontStyle: "italic" }}>"{ev.score_reasoning}"</p>
              </motion.div>
            )}

            {/* V1 fallback — Category Scores */}
            {call.scorable && ev?.category_scores && Object.keys(ev.category_scores).length > 0 && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.44 }}>
                <SectionHeader icon={Target} label="Category Scores" color="#307DC0" />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 32px", marginTop: 12 }}>
                  {Object.entries(ev.category_scores).map(([name, score], i) => {
                    const max = CATEGORY_MAX[name] ?? 100;
                    const pct = Math.min(100, Math.round((score / max) * 100));
                    const sc2 = scoreColor(pct);
                    return (
                      <div key={name}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                          <span style={{ fontSize: 11, fontWeight: 500, color: "#94a3b8" }}>{name}</span>
                          <span style={{ fontSize: 12, fontWeight: 800, color: sc2.color, fontVariantNumeric: "tabular-nums" }}>
                            {score}<span style={{ color: "#334155", fontWeight: 400 }}>/{max}</span>
                          </span>
                        </div>
                        <div style={{ height: 5, borderRadius: 99, background: "rgba(255,255,255,0.05)", overflow: "hidden" }}>
                          <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }}
                            transition={{ duration: 0.7, delay: 0.1 + i * 0.04, ease: "easeOut" }}
                            style={{ height: "100%", borderRadius: 99, background: `linear-gradient(90deg, ${sc2.color}, rgba(${sc2.rgb},0.5))` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* V1 fallback — Strengths + Missed */}
            {call.scorable && ((ev?.strengths?.length ?? 0) > 0 || (ev?.missed_opportunities?.length ?? 0) > 0) && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.48 }}
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                {(ev?.strengths?.length ?? 0) > 0 && (
                  <div>
                    <SectionHeader icon={TrendingUp} label="Strengths" color="#43B749" />
                    <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "flex", flexDirection: "column", gap: 6 }}>
                      {ev!.strengths!.map((s, i) => (
                        <li key={i} style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.6, padding: "8px 12px", borderRadius: 9, background: "rgba(67,183,73,0.05)", border: "1px solid rgba(67,183,73,0.12)", display: "flex", gap: 8 }}>
                          <span style={{ color: "#43B749", flexShrink: 0, marginTop: 2 }}>✓</span>{s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(ev?.missed_opportunities?.length ?? 0) > 0 && (
                  <div>
                    <SectionHeader icon={TrendingDown} label="Missed Opportunities" color="#FCAF17" />
                    <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "flex", flexDirection: "column", gap: 6 }}>
                      {ev!.missed_opportunities!.map((s, i) => (
                        <li key={i} style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.6, padding: "8px 12px", borderRadius: 9, background: "rgba(252,175,23,0.05)", border: "1px solid rgba(252,175,23,0.12)", display: "flex", gap: 8 }}>
                          <span style={{ color: "#FCAF17", flexShrink: 0, marginTop: 2 }}>!</span>{s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </motion.div>
            )}

            {/* V1 fallback — Coaching Actions */}
            {call.scorable && !ev?.from_block && (ev?.coaching_actions?.length ?? 0) > 0 && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.52 }}>
                <SectionHeader icon={Mic} label="Coaching Actions" color="#94a3b8" />
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginTop: 10 }}>
                  {ev!.coaching_actions!.map((a, i) => {
                    const tc = a.type === "behavioral" ? { color: "#307DC0", bg: "rgba(48,125,192,0.08)", border: "rgba(48,125,192,0.2)" }
                             : a.type === "tactical"   ? { color: "#FCAF17", bg: "rgba(252,175,23,0.06)",  border: "rgba(252,175,23,0.2)"  }
                             :                           { color: "#43B749", bg: "rgba(67,183,73,0.06)",   border: "rgba(67,183,73,0.2)"   };
                    return (
                      <div key={i} style={{ padding: "12px 14px", borderRadius: 12, display: "flex", flexDirection: "column", gap: 8, background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)" }}>
                        <span style={{ fontSize: 9, fontWeight: 800, padding: "2px 8px", borderRadius: 5, alignSelf: "flex-start", textTransform: "uppercase", letterSpacing: "0.07em", color: tc.color, background: tc.bg, border: `1px solid ${tc.border}` }}>
                          {a.type}
                        </span>
                        <span style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.6 }}>{a.action}</span>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* V1 fallback — Evidence snippets */}
            {call.scorable && (ev?.evidence_snippets?.length ?? 0) > 0 && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.56 }}>
                <SectionHeader label="Evidence" color="#64748b" />
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                  {ev!.evidence_snippets!.map((e, i) => (
                    <div key={i} style={{ padding: "12px 14px", borderRadius: 12, background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
                      <p style={{ fontSize: 12, color: "#cbd5e1", lineHeight: 1.6, margin: "0 0 6px", fontStyle: "italic" }}>"{e.quote}"</p>
                      <p style={{ fontSize: 11, color: "#475569", lineHeight: 1.5, margin: 0 }}>{e.why_it_matters}</p>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* Call Summary */}
            {ev?.call_summary && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.50 }}
                style={{ borderRadius: 14, border: "1px solid rgba(48,125,192,0.2)", background: "rgba(48,125,192,0.05)" }}>
                {/* Header row */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderBottom: "1px solid rgba(48,125,192,0.12)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    <Mic size={13} style={{ color: "#307DC0" }} />
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#307DC0", textTransform: "uppercase", letterSpacing: "0.08em" }}>Call Summary</span>
                  </div>
                  <button
                    onClick={() => {
                      if (speaking) {
                        window.speechSynthesis.cancel();
                        setSpeaking(false);
                        setActiveWordIndex(-1);
                      } else {
                        window.speechSynthesis.cancel();
                        wordIdxRef.current = 0;

                        const utt = new SpeechSynthesisUtterance(ev.call_summary!);
                        utt.rate = 0.95;

                        // Primary: onboundary word counter (exact sync)
                        utt.onboundary = (e) => {
                          if (e.name !== "word") return;
                          setActiveWordIndex(wordIdxRef.current);
                          wordIdxRef.current++;
                        };


                        const done = () => { setSpeaking(false); setActiveWordIndex(-1); };
                        utt.onend   = done;
                        utt.onerror = done;
                        window.speechSynthesis.speak(utt);
                        setSpeaking(true);
                      }
                    }}
                    style={{
                      display: "flex", alignItems: "center", gap: 6,
                      padding: "5px 12px", borderRadius: 8, border: "none", cursor: "pointer",
                      fontSize: 11, fontWeight: 700, letterSpacing: "0.04em",
                      background: speaking ? "rgba(237,31,36,0.12)" : "rgba(48,125,192,0.12)",
                      color: speaking ? "#ED1F24" : "#307DC0",
                      transition: "background 0.15s, color 0.15s",
                    }}
                  >
                    {speaking ? <><VolumeX size={12} /> Stop</> : <><Volume2 size={12} /> Listen</>}
                  </button>
                </div>
                {/* Body — word-highlighted during TTS */}
                <p style={{ margin: 0, padding: "14px 16px", fontSize: 13, color: "#94a3b8", lineHeight: 1.8 }}>
                  {(() => {
                    const text = ev.call_summary!;
                    const tokens = [...text.matchAll(/(\S+)(\s*)/g)];
                    return tokens.map((m, i) => (
                      <React.Fragment key={i}>
                        <span style={i === activeWordIndex ? {
                          background: "rgba(48,125,192,0.35)", borderRadius: 3,
                          color: "#e2e8f0", padding: "0 2px",
                        } : {}}>
                          {m[1]}
                        </span>
                        {m[2]}
                      </React.Fragment>
                    ));
                  })()}
                </p>
              </motion.div>
            )}

            {/* Transcript */}
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: 0.52 }}
              style={{ borderTop: "1px solid rgba(255,255,255,0.05)", paddingTop: 16 }}>
              <button
                onClick={handleTranscriptToggle}
                style={{
                  display: "flex", alignItems: "center", gap: 6,
                  background: "none", border: "none", cursor: "pointer",
                  fontSize: 11, fontWeight: 700, color: "#475569",
                  textTransform: "uppercase", letterSpacing: "0.08em",
                  transition: "color 0.15s",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "#94a3b8")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "#475569")}
              >
                <ChevronDown size={13} style={{ transform: showTranscript ? "rotate(180deg)" : "none", transition: "transform 0.2s" }} />
                {transcriptLoading ? "Loading…" : "Transcript"}
              </button>
              {showTranscript && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  style={{ overflow: "hidden" }}
                >
                  <div style={{
                    marginTop: 10, padding: "14px 16px", borderRadius: 12,
                    fontSize: 12, color: "#64748b", lineHeight: 1.8, whiteSpace: "pre-wrap",
                    background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)",
                    maxHeight: 280, overflowY: "auto",
                  }}>
                    {transcript || "No transcript available."}
                  </div>
                </motion.div>
              )}
            </motion.div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

function SectionHeader({ icon: Icon, label, color }: { icon?: React.ElementType; label: string; color: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      {Icon && <Icon size={12} style={{ color }} />}
      <span style={{ fontSize: 10, fontWeight: 700, color, textTransform: "uppercase", letterSpacing: "0.09em" }}>{label}</span>
    </div>
  );
}

/* ── Main component ──────────────────────────────────────────────── */

export default function LiveCallsClient({ calls, totalCalls, filteredCount, scorableCount, avgScore: avgScoreServer, page, pageSize, agents: agentsProp, companies, initialFilters, accessRole, showCost = false, currentUserId, disputedCallMap = {} }: Props) {
  const searchParams = useSearchParams();
  const router       = useRouter();
  const pathname     = usePathname();
  const [isPending, startTransition] = useTransition();

  // ── UI-only state (not in URL) ───────────────────────────────────────────
  const [selected,        setSelected]        = useState<LiveCall | null>(null);
  const [disputeOpen,     setDisputeOpen]     = useState(false);
  const [disputeCategory, setDisputeCategory] = useState<string>("FROM Block");
  const [disputeReason,   setDisputeReason]   = useState("");
  const [disputeLoading,  setDisputeLoading]  = useState(false);
  const [disputeError,    setDisputeError]    = useState<string | null>(null);
  const [disputeSuccess,  setDisputeSuccess]  = useState(false);
  const [localDisputeMap, setLocalDisputeMap] = useState<Record<string, string>>(disputedCallMap);
  const [exportOpen,      setExportOpen]      = useState(false);

  // Search is local with debounce so typing feels instant
  const [searchText, setSearchText] = useState(initialFilters.search);
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const callId = searchParams.get("callId");
    if (callId) {
      const match = calls.find(c => c.id === callId);
      if (match) setSelected(match);
    }
  }, []);

  // ── URL-based filter state (read from initialFilters prop) ───────────────
  const companyId   = initialFilters.company;
  const agentIds    = initialFilters.agentIds;
  const direction   = initialFilters.direction;
  const duration    = initialFilters.duration;
  const role        = initialFilters.role;
  const scorable    = initialFilters.scorable;
  const period      = initialFilters.period as DatePeriod;
  const customFrom  = initialFilters.customFrom;
  const customTo    = initialFilters.customTo;

  // ── Update URL helper (resets page on filter changes) ───────────────────
  const pushFilters = useCallback((updates: Partial<InitialFilters & { page: number }>) => {
    const next = { ...initialFilters, ...updates };
    const params = new URLSearchParams();
    if (next.period !== "today")       params.set("period", next.period);
    if (next.customFrom)               params.set("from",   next.customFrom);
    if (next.customTo)                 params.set("to",     next.customTo);
    if (next.direction !== "all")      params.set("direction", next.direction);
    if (next.duration !== "2")         params.set("duration",  next.duration);
    if (next.role !== "all")           params.set("role",    next.role);
    if (next.scorable !== "scorable")  params.set("scorable", next.scorable);
    if (next.company !== "all")        params.set("company", next.company);
    if (next.agentIds.length > 0)      params.set("agents", next.agentIds.join(","));
    if (next.search)                   params.set("search", next.search);
    const p = (updates as any).page ?? 1;
    if (p > 1) params.set("page", String(p));
    startTransition(() => { router.push(`${pathname}?${params.toString()}`); });
  }, [initialFilters, pathname, router]);

  const setCompanyId  = (v: string)   => pushFilters({ company:   v });
  const setAgentIds   = (v: string[]) => pushFilters({ agentIds:  v });
  const setDirection  = (v: string)   => pushFilters({ direction: v });
  const setDuration   = (v: string)   => pushFilters({ duration:  v });
  const setRole       = (v: string)   => pushFilters({ role:      v });
  const setScorable   = (v: string)   => pushFilters({ scorable:  v });
  const setPeriod     = (v: DatePeriod) => pushFilters({ period:  v });
  const setCustomFrom = (v: string)   => pushFilters({ customFrom: v });
  const setCustomTo   = (v: string)   => pushFilters({ customTo:   v });
  const setPage       = (p: number)   => pushFilters({ page: p } as any);

  // Debounced search
  const setSearch = (v: string) => {
    setSearchText(v);
    if (searchDebounce.current) clearTimeout(searchDebounce.current);
    searchDebounce.current = setTimeout(() => pushFilters({ search: v }), 400);
  };


  const [leadSource,   setLeadSource]   = useState("all");

  const isAdmin = accessRole === "admin" || accessRole === "super_admin";

  const exportDefaultCols: ColDef<LiveCall>[] = [
    { label: "Date",        getValue: r => new Date(r.created_at).toLocaleDateString() },
    { label: "Time",        getValue: r => new Date(r.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) },
    { label: "Contact",     getValue: r => r.contact_name },
    { label: "Phone",       getValue: r => r.contact_phone },
    { label: "Agent",       getValue: r => r.agent?.full_name },
    { label: "Agent Phone", getValue: r => r.agent_phone },
    { label: "Agent Type",  getValue: r => r.agent?.agent_type?.toUpperCase() },
    { label: "Direction",   getValue: r => r.direction ? r.direction.charAt(0).toUpperCase() + r.direction.slice(1) : null },
    { label: "Duration",    getValue: r => `${Math.floor(r.duration_sec / 60)}:${String(r.duration_sec % 60).padStart(2, "0")}` },
    { label: "Score",       getValue: r => r.score },
    { label: "Scorable",    getValue: r => r.scorable ? "Yes" : "No" },
    { label: "Result",      getValue: r => r.call_result },
    { label: "Stage",       getValue: r => r.call_stage },
    { label: "Lead Source", getValue: r => r.evaluation?.meta?.lead_source },
    { label: "CRM Link",    getValue: r => r.crm_link },
  ];
  const exportExtraCols: ColDef<LiveCall>[] = [
    { label: "Score Band",           getValue: r => r.evaluation?.score_band },
    { label: "Call Type",            getValue: r => r.evaluation?.call_type },
    { label: "Opportunity Level",    getValue: r => r.evaluation?.opportunity_level },
    { label: "Confidence",           getValue: r => r.evaluation?.confidence != null ? `${Math.round(r.evaluation.confidence * 100)}%` : null },
    { label: "Score Reasoning",      getValue: r => r.evaluation?.score_reasoning },
    { label: "Strengths",            getValue: r => r.evaluation?.strengths?.join("; ") },
    { label: "Missed Opportunities", getValue: r => r.evaluation?.missed_opportunities?.join("; ") },
    { label: "Coaching Actions",     getValue: r => r.evaluation?.coaching_actions?.map(a => `[${a.type}] ${a.action}`).join(" | ") },
    { label: "Penalties",            getValue: r => r.evaluation?.penalties?.map(p => { const a = p as unknown as Record<string,unknown>; return "code" in p ? `${a.code} -${p.points}pts` : `${a.type} -${p.points}pts: ${a.reason}`; }).join(" | ") },
    { label: "Transcript",           getValue: r => r.transcript },
  ];

  // Agents come from server — use directly
  const agents = agentsProp;

  // Lead sources derived from current page (best-effort — server-side impl deferred)
  const leadSources = useMemo(() => {
    const set = new Set<string>();
    calls.forEach(c => { const ls = c.evaluation?.meta?.lead_source; if (ls) set.add(ls); });
    return Array.from(set).sort();
  }, [calls]);

  // Data is already filtered + paginated from server — use as-is
  const filtered = calls;
  const pageRows = calls;

  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const safePage   = page;

  const avgScore = avgScoreServer;

  const inputStyle: React.CSSProperties = {
    background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 9, color: "#e2e8f0", outline: "none", fontSize: 12,
    padding: "7px 12px", transition: "border-color 0.15s",
  };

  return (
    <div style={{ padding: "28px 32px" }}>

      {/* ── Header ── */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        style={{ marginBottom: 24 }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
              <div style={{
                width: 26, height: 26, borderRadius: 7,
                background: "rgba(48,125,192,0.15)", border: "1px solid rgba(48,125,192,0.25)",
                display: "flex", alignItems: "center", justifyContent: "center",
              }}>
                <Phone size={12} style={{ color: "#307DC0" }} />
              </div>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#307DC0", textTransform: "uppercase", letterSpacing: "0.09em" }}>Live Calls</span>
            </div>
            <h1 style={{ fontSize: 28, fontWeight: 900, color: "#fff", letterSpacing: "-0.02em", margin: "0 0 4px" }}>
              Call Log
            </h1>
            <p style={{ fontSize: 13, color: "#64748b", margin: 0 }}>
              {totalCalls.toLocaleString()} Calls Total. Click Any Row To View Scoring Details.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 12, flexShrink: 0 }}>
            {/* Summary stats */}
            <div style={{ display: "flex", gap: 10 }}>
              {[
                { label: "Showing",    value: `${filteredCount.toLocaleString()} / ${totalCalls.toLocaleString()}`, color: "#fff" },
                { label: "Avg Score",  value: avgScore !== null ? String(avgScore) : "—", color: avgScore !== null ? scoreColor(avgScore).color : "#475569" },
                { label: "Scorable",   value: `${scorableCount.toLocaleString()}`, color: "#43B749" },
              ].map(({ label, value, color }) => (
                <div key={label} style={{
                  background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)",
                  borderRadius: 12, padding: "10px 16px", textAlign: "center", minWidth: 72,
                }}>
                  <p style={{ fontSize: 20, fontWeight: 900, color, margin: "0 0 2px", letterSpacing: "-0.02em" }}>{value}</p>
                  <p style={{ fontSize: 10, color: "#475569", margin: 0, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</p>
                </div>
              ))}
            </div>
            {/* Company filter + date picker in same row */}
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {accessRole === "super_admin" && companies.length > 0 && (
                <Select value={companyId} onValueChange={setCompanyId}>
                  <SelectTrigger placeholder="All Companies" className="w-auto min-w-[160px] text-xs py-2" />
                  <SelectContent>
                    <SelectItem value="all">All Companies</SelectItem>
                    {companies.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <DateRangePicker
                period={period}
                customFrom={customFrom}
                customTo={customTo}
                onPeriod={setPeriod}
                onCustomFrom={setCustomFrom}
                onCustomTo={setCustomTo}
                activeColor="#307DC0"
              />
            </div>
          </div>
        </div>
      </motion.div>

      {/* ── Filters ── */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.08 }}
        style={{
          background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)",
          borderRadius: 14, padding: "14px 16px", marginBottom: 20,
          display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center",
        }}
      >
        {/* Search */}
        <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
          <Search size={12} style={{ position: "absolute", left: 10, color: "#334155", pointerEvents: "none" }} />
          <input
            placeholder="Search contact, agent…"
            value={searchText}
            onChange={e => setSearch(e.target.value)}
            style={{ ...inputStyle, paddingLeft: 28, width: 180 }}
            onFocus={e => (e.currentTarget.style.borderColor = "rgba(48,125,192,0.4)")}
            onBlur={e => (e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)")}
          />
          {searchText && (
            <button onClick={() => setSearch("")} style={{ position: "absolute", right: 8, background: "none", border: "none", cursor: "pointer", color: "#475569", display: "flex" }}>
              <X size={11} />
            </button>
          )}
        </div>

        <div style={{ width: 1, height: 24, background: "rgba(255,255,255,0.06)" }} />

        {/* Agent */}
        {agents.length > 1 && (
          <MultiSelect options={agents} selected={agentIds} onChange={setAgentIds} placeholder="Agents" className="min-w-[90px] py-1.5" />
        )}

        <Select value={direction} onValueChange={setDirection}>
          <SelectTrigger placeholder="Direction" className="w-auto min-w-[90px] text-xs py-1.5" />
          <SelectContent>{DIRECTIONS.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent>
        </Select>

        <Select value={duration} onValueChange={setDuration}>
          <SelectTrigger placeholder="Duration" className="w-auto min-w-[90px] text-xs py-1.5" />
          <SelectContent>{DURATIONS.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent>
        </Select>

        <Select value={role} onValueChange={setRole}>
          <SelectTrigger placeholder="Role" className="w-auto min-w-[80px] text-xs py-1.5" />
          <SelectContent>{ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
        </Select>

        <Select value={scorable} onValueChange={setScorable}>
          <SelectTrigger placeholder="Scorable" className="w-auto min-w-[90px] text-xs py-1.5" />
          <SelectContent>{SCORABLE_OPTS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>

        {leadSources.length > 0 && (
          <Select value={leadSource} onValueChange={setLeadSource}>
            <SelectTrigger placeholder="Lead Source" className="w-auto min-w-[100px] text-xs py-1.5" />
            <SelectContent>
              <SelectItem value="all">All Sources</SelectItem>
              {leadSources.map(ls => <SelectItem key={ls} value={ls}>{ls}</SelectItem>)}
            </SelectContent>
          </Select>
        )}

        {isAdmin && (
          <button
            onClick={() => setExportOpen(true)}
            style={{
              marginLeft: "auto", display: "flex", alignItems: "center", gap: 6,
              padding: "7px 13px", borderRadius: 9, cursor: "pointer",
              background: "rgba(48,125,192,0.1)", border: "1px solid rgba(48,125,192,0.25)",
              color: "#307DC0", fontSize: 12, fontWeight: 700,
            }}
          >
            <Download size={12} /> Export
          </button>
        )}
      </motion.div>

      {/* ── Table ── */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.12 }}
        className="glass rounded-2xl overflow-hidden"
      >
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ background: "rgba(255,255,255,0.015)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
              {["Date", "Contact", "Agent", "Direction", "Duration", "Score", "Result", "Stage", "Lead Source", "CRM Link", ...(showCost ? ["Cost"] : [])].map((h) => (
                <th key={h} style={{
                  padding: "11px 14px", textAlign: "center",
                  fontSize: 10, fontWeight: 800, color: "#e2e8f0",
                  textTransform: "uppercase", letterSpacing: "0.08em",
                }}>{h}</th>
              ))}
              <th style={{ width: 28 }} />
            </tr>
          </thead>
          <tbody>
            <AnimatePresence>
            {filteredCount === 0 && (
              <tr>
                <td colSpan={12} style={{ padding: "60px 16px", textAlign: "center" }}>
                  <div style={{
                    width: 44, height: 44, borderRadius: 12, margin: "0 auto 10px",
                    background: "rgba(48,125,192,0.08)", border: "1px solid rgba(48,125,192,0.15)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                  }}>
                    <Phone size={18} style={{ color: "#334155" }} />
                  </div>
                  <p style={{ fontSize: 14, fontWeight: 600, color: "#334155", margin: "0 0 4px" }}>No Calls Found</p>
                  <p style={{ fontSize: 12, color: "#1e293b", margin: 0 }}>Try Adjusting Your Filters.</p>
                </td>
              </tr>
            )}
            {pageRows.map((c, i) => {
              const sc = scoreColor(c.score);
              const rs = resultStyle(c.call_result);
              const agentName = c.agent?.full_name ?? c.agent_phone;
              return (
                <motion.tr
                  key={c.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.22, delay: Math.min(i * 0.025, 0.35) }}
                  onClick={() => setSelected(c)}
                  style={{
                    borderBottom: "1px solid rgba(255,255,255,0.03)",
                    cursor: "pointer", transition: "background 0.12s",
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = "rgba(48,125,192,0.04)")}
                  onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                >
                  {/* Date */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    <p style={{ fontSize: 12, fontWeight: 600, color: "#94a3b8", margin: "0 0 1px" }}>{fmtDate(c.created_at)}</p>
                    <p style={{ fontSize: 10, fontWeight: 500, color: "#475569", margin: 0 }}>{fmtTime(c.created_at)}</p>
                  </td>

                  {/* Contact */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    <p style={{ fontSize: 13, fontWeight: 600, color: "#e2e8f0", margin: "0 0 2px" }}>
                      {c.contact_name ?? "Unknown"}
                    </p>
                    <p style={{ fontSize: 11, fontFamily: "monospace", color: "#475569", margin: 0 }}>
                      {c.contact_phone ?? "—"}
                    </p>
                  </td>

                  {/* Agent */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    <p style={{ fontSize: 12, fontWeight: 600, color: "#e2e8f0", margin: "0 0 2px" }}>{agentName}</p>
                    {c.agent?.agent_type && (
                      <Badge variant={
                        c.agent.agent_type === "none"
                          ? (c.agent.access_role === "admin" || c.agent.access_role === "super_admin" ? "admin" : "user")
                          : c.agent.agent_type as any
                      } />
                    )}
                  </td>

                  {/* Direction */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    <span style={{
                      display: "inline-flex", alignItems: "center", gap: 4,
                      fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6,
                      ...(c.direction === "outbound"
                        ? { color: "#43B749", background: "rgba(67,183,73,0.1)", border: "1px solid rgba(67,183,73,0.2)" }
                        : { color: "#307DC0", background: "rgba(48,125,192,0.1)", border: "1px solid rgba(48,125,192,0.2)" }),
                    }}>
                      {c.direction === "outbound" ? <PhoneOutgoing size={10} /> : <PhoneIncoming size={10} />}
                      {c.direction === "outbound" ? "OUT" : "IN"}
                    </span>
                  </td>

                  {/* Duration */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    <span style={{ fontSize: 12, fontWeight: 600, fontFamily: "monospace", color: "#94a3b8" }}>{fmtDuration(c.duration_sec)}</span>
                  </td>

                  {/* Score */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    {c.score !== null ? (
                      <span style={{
                        display: "inline-block", fontSize: 13, fontWeight: 900,
                        color: sc.color, background: sc.bg,
                        padding: "2px 10px", borderRadius: 99, minWidth: 38, textAlign: "center",
                        border: `1px solid rgba(${sc.rgb},0.25)`,
                      }}>
                        {c.score}
                      </span>
                    ) : (
                      <span style={{ fontSize: 12, color: "#334155" }}>—</span>
                    )}
                  </td>

                  {/* Result */}
                  <td style={{ padding: "12px 14px", textAlign: "center", maxWidth: 180 }}>
                    <span style={{
                      fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 6,
                      color: rs.color, background: rs.bg,
                      display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                      maxWidth: "100%",
                    }}
                      title={c.call_result ?? undefined}
                    >
                      {c.call_result ?? "—"}
                    </span>
                  </td>

                  {/* Stage */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: "#94a3b8" }}>{c.call_stage ?? "—"}</span>
                  </td>

                  {/* Lead Source */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    {c.evaluation?.meta?.lead_source ? (
                      <span style={{
                        fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6,
                        color: "#FCAF17", background: "rgba(252,175,23,0.1)", border: "1px solid rgba(252,175,23,0.2)",
                        whiteSpace: "nowrap",
                      }}>
                        {c.evaluation.meta.lead_source}
                      </span>
                    ) : (
                      <span style={{ fontSize: 12, color: "#334155" }}>—</span>
                    )}
                  </td>

                  {/* CRM Link */}
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    {c.crm_link ? (
                      <a
                        href={c.crm_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          display: "inline-flex", alignItems: "center", gap: 4,
                          fontSize: 11, fontWeight: 600, color: "#307DC0",
                          textDecoration: "none", padding: "4px 8px", borderRadius: 7,
                          background: "rgba(48,125,192,0.1)", border: "1px solid rgba(48,125,192,0.2)",
                        }}
                      >
                        <ExternalLink size={11} /> CRM
                      </a>
                    ) : (
                      <span style={{ fontSize: 12, color: "#334155" }}>—</span>
                    )}
                  </td>

                  {/* Cost */}
                  {showCost && (
                    <td style={{ padding: "12px 14px", textAlign: "center" }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: "#FCAF17" }}>
                        {c.cost_usd > 0 ? `$${c.cost_usd.toFixed(4)}` : "—"}
                      </span>
                    </td>
                  )}

                  {/* Arrow */}
                  <td style={{ padding: "12px 10px", width: 28 }}>
                    <ChevronRight size={13} style={{ color: "#334155" }} />
                  </td>
                </motion.tr>
              );
            })}
            </AnimatePresence>
          </tbody>
        </table>

        {/* Pagination */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 20px", borderTop: "1px solid rgba(255,255,255,0.05)" }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: "#475569" }}>
            {filteredCount === 0 ? "0 calls" : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, filteredCount)} of ${filteredCount.toLocaleString()}`}
            {isPending && <span style={{ marginLeft: 8, color: "#307DC0" }}>loading…</span>}
          </span>
          {totalPages > 1 && (
            <div style={{ display: "flex", gap: 4 }}>
              {Array.from({ length: Math.min(totalPages, 10) }, (_, i) => i + 1).map((p) => (
                <button key={p} onClick={() => setPage(p)} style={{
                  minWidth: 30, height: 30, borderRadius: 8, border: "none",
                  fontSize: 12, fontWeight: 600, cursor: "pointer",
                  background: p === safePage ? "#307DC0" : "rgba(255,255,255,0.04)",
                  color: p === safePage ? "#fff" : "#475569",
                  transition: "background 0.15s",
                }}>{p}</button>
              ))}
              {totalPages > 10 && <span style={{ color: "#475569", fontSize: 12, padding: "0 4px", alignSelf: "center" }}>…{totalPages}</span>}
            </div>
          )}
          {totalPages > 1 && (
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => setPage(Math.max(1, safePage - 1))} disabled={safePage === 1} style={{
                padding: "5px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.08)",
                fontSize: 12, fontWeight: 600, background: "transparent",
                cursor: safePage === 1 ? "default" : "pointer",
                color: safePage === 1 ? "#334155" : "#94a3b8", opacity: safePage === 1 ? 0.4 : 1,
              }}>← Prev</button>
              <button onClick={() => setPage(Math.min(totalPages, safePage + 1))} disabled={safePage === totalPages} style={{
                padding: "5px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.08)",
                fontSize: 12, fontWeight: 600, background: "transparent",
                cursor: safePage === totalPages ? "default" : "pointer",
                color: safePage === totalPages ? "#334155" : "#94a3b8", opacity: safePage === totalPages ? 0.4 : 1,
              }}>Next →</button>
            </div>
          )}
        </div>
      </motion.div>

      {selected && (
        <DetailModal
          call={selected}
          onClose={() => setSelected(null)}
          currentUserId={currentUserId}
          localDisputeMap={localDisputeMap}
          onDisputeClick={() => {
            setDisputeOpen(true);
            setDisputeError(null);
            setDisputeSuccess(false);
            setDisputeCategory(getDisputeCategories(selected?.agent?.agent_type)[0]);
            setDisputeReason("");
          }}
        />
      )}

      {/* Dispute submission modal */}
      {disputeOpen && selected && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 200,
          background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => setDisputeOpen(false)}>
          <div style={{
            background: "#0F2032", border: "1px solid rgba(48,125,192,0.2)",
            borderRadius: 18, padding: 28, width: "100%", maxWidth: 480,
            boxShadow: "0 24px 60px rgba(0,0,0,0.6)",
          }} onClick={(e) => e.stopPropagation()}>
            {disputeSuccess ? (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <p style={{ fontSize: 32, margin: "0 0 12px" }}>✅</p>
                <p style={{ fontSize: 16, fontWeight: 700, color: "#43B749", margin: "0 0 6px" }}>Dispute Submitted</p>
                <p style={{ fontSize: 13, color: "#64748b", margin: "0 0 20px" }}>Your QA team has been notified and will review this call.</p>
                <button onClick={() => setDisputeOpen(false)} style={{
                  padding: "9px 24px", borderRadius: 10, background: "#307DC0", border: "none",
                  color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer",
                }}>Close</button>
              </div>
            ) : (
              <>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "#e2e8f0", margin: "0 0 4px" }}>Dispute This Score</h3>
                <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 20px" }}>
                  Call: {selected.contact_name ?? selected.contact_phone ?? "Unknown"} · Score: {selected.score ?? "—"}
                </p>

                <div style={{ marginBottom: 14 }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: "#475569", margin: "0 0 8px", textTransform: "uppercase", letterSpacing: "0.06em" }}>Category</p>
                  <Select value={disputeCategory} onValueChange={setDisputeCategory}>
                    <SelectTrigger className="w-full" />
                    <SelectContent>
                      {getDisputeCategories(selected?.agent?.agent_type).map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div style={{ marginBottom: 18 }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: "#475569", margin: "0 0 8px", textTransform: "uppercase", letterSpacing: "0.06em" }}>Reason</p>
                  <textarea
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    placeholder="Explain why this score is incorrect..."
                    rows={3}
                    style={{
                      width: "100%", padding: "10px 14px", borderRadius: 10, resize: "vertical",
                      background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
                      color: "#e2e8f0", fontSize: 13, lineHeight: 1.6, outline: "none", boxSizing: "border-box",
                    }}
                  />
                </div>

                {disputeError && <p style={{ fontSize: 12, color: "#ED1F24", margin: "0 0 12px" }}>{disputeError}</p>}

                <div style={{ display: "flex", gap: 10 }}>
                  <button onClick={() => setDisputeOpen(false)} style={{
                    flex: 1, padding: "10px", borderRadius: 10, cursor: "pointer",
                    background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
                    color: "#94a3b8", fontSize: 13, fontWeight: 600,
                  }}>Cancel</button>
                  <button
                    disabled={disputeLoading}
                    onClick={async () => {
                      if (!disputeReason.trim()) { setDisputeError("Please provide a reason."); return; }
                      setDisputeLoading(true); setDisputeError(null);
                      try {
                        await submitDispute(selected.id, disputeCategory, disputeReason.trim());
                        setDisputeSuccess(true);
                        setLocalDisputeMap((m) => ({ ...m, [selected.id]: "pending" }));
                      } catch (e) {
                        setDisputeError(e instanceof Error ? e.message : "Failed to submit");
                      } finally {
                        setDisputeLoading(false);
                      }
                    }}
                    style={{
                      flex: 1, padding: "10px", borderRadius: 10, cursor: disputeLoading ? "not-allowed" : "pointer",
                      background: "#FCAF17", border: "none", color: "#0D1C2A", fontSize: 13, fontWeight: 700,
                      opacity: disputeLoading ? 0.6 : 1,
                    }}
                  >
                    {disputeLoading ? "Submitting…" : "Submit Dispute"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {exportOpen && (
        <ExportModal
          onClose={() => setExportOpen(false)}
          data={calls as unknown as Record<string, unknown>[]}
          defaultCols={exportDefaultCols as unknown as ColDef<Record<string, unknown>>[]}
          extraCols={exportExtraCols as unknown as ColDef<Record<string, unknown>>[]}
          filenamePrefix="Call-Logs"
          onServerExport={(cols, fromDate, toDate) => {
            const params = new URLSearchParams();
            if (fromDate) params.set("from", fromDate);
            if (toDate)   params.set("to",   toDate);
            if (direction  !== "all") params.set("direction",  direction);
            if (duration   !== "all") params.set("duration",   duration);
            if (role       !== "all") params.set("role",       role);
            if (scorable   !== "all") params.set("scorable",   scorable);
            if (leadSource !== "all") params.set("leadSource", leadSource);
            if (agentIds.length > 0)  params.set("agentIds",   agentIds.join(","));
            if (companyId  !== "all") params.set("companyId",  companyId);
            params.set("cols", cols.join(","));
            const a = document.createElement("a");
            a.href = `/api/sales-coach/live-calls/export?${params.toString()}`;
            a.click();
          }}
        />
      )}
    </div>
  );
}
