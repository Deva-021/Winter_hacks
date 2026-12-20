"use client";
/**
 * Solution map — the brief, decoded against live data in plain words.
 *
 * Four simple answers on one screen:
 *   1. The hard part → the mechanism that solves each requirement.
 *   2. The hall in 3D → a live real-time model of this wedding.
 *   3. The pipeline → live state of every stage + the six Step Functions steps.
 *   4. The AWS architecture → one diagram, one SAM template.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Accessibility, ArrowRight, BadgeCheck, Box, CheckCircle2, Clock,
  HeartHandshake, Layers, Snowflake, Sparkles, Target,
} from "lucide-react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type {
  Analytics, Constraint, Guest, Job, PlanSummary, SeatingPlan, VenueTable,
} from "@/lib/types";
import { Card, EmptyState, ErrorNote, SectionTitle, Spinner } from "@/components/ui";
import AwsArchitecture from "@/components/AwsArchitecture";
import Venue3D from "@/components/Venue3D";
import TableInfoCard from "@/components/TableInfoCard";
import { buildPipeline, lateRsvpDelta, type PipelineStage } from "@/lib/solution";
import { fmtAgo } from "@/lib/format";

const SFN_STEPS: [string, string][] = [
  ["load_data", "Load data"],
  ["validate_inputs", "Validate inputs"],
  ["solve", "Solve"],
  ["validate_solution", "Re-validate"],
  ["compare_plans", "Compare"],
  ["persist", "Persist"],
];

const STATE_STYLE: Record<PipelineStage["state"], string> = {
  done: "border-forest/35 bg-forest/[0.06]",
  active: "border-gold/60 bg-gold/[0.08]",
  todo: "border-champagne/60 bg-white/60",
};

const STATE_DOT: Record<PipelineStage["state"], string> = {
  done: "bg-forest text-ivory",
  active: "bg-gold text-white",
  todo: "bg-sand text-warmgrey",
};

const SECTION_LABEL = "text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep";

/** The hackathon problem statement, line by line, and how WarmSeatAI answers it. */


export default function SolutionPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const [tableId, setTableId] = useState<string | null>(null);

  const analyticsApi = useApi<Analytics>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/analytics`) : null), [wid], {pollMs: 20000});
  const tablesApi = useApi<{ tables: VenueTable[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/tables`) : null), [wid], {pollMs: 20000});
  const constraintsApi = useApi<{ constraints: Constraint[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/constraints`) : null), [wid], {pollMs: 20000});
  const guestsApi = useApi<{ guests: Guest[] }>(
    async () => (wid ? api.guestDirectory(wid) : null), [wid], {pollMs: 20000});
  const jobsApi = useApi<{ jobs: Job[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/optimization/jobs`) : null),
    [wid], { pollMs: 4000 });
  const plansApi = useApi<{ plans: PlanSummary[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/plans`) : null), [wid], {pollMs: 20000});

  const latestVersion = plansApi.data?.plans?.[0]?.version ?? null;
  const planApi = useApi<SeatingPlan>(
    async () => (wid && latestVersion
      ? api.get(`/api/v1/weddings/${wid}/plans/${latestVersion}`) : null),
    [wid, latestVersion]);
  const planDetail = planApi.data ?? null;

  const a = analyticsApi.data;
  const tables = tablesApi.data?.tables || [];
  const constraints = constraintsApi.data?.constraints || [];
  const guests = guestsApi.data?.guests || [];
  const jobs = jobsApi.data?.jobs || [];
  const plans = plansApi.data?.plans || [];

  const derived = useMemo(() => {
    const lastJob = jobs[0];
    const latest = plans[0];
    const approved = plans.find((p) => p.status === "approved");
    const confirmed = a?.attendance.confirmed ?? 0;
    const approvedSeated = approved
      ? (approved.summary?.seated ?? approved.seated ?? 0)
      : null;
    const checkedIn = guests.filter((g) => (g.checkedInAt ?? 0) > 0).length;
    const feuds = constraints.filter(
      (c) => c.type === "separate" && c.enabled !== false).length;
    const accessibleTables = tables.filter((t) => t.wheelchairAccessible).length;
    const warmTables = tables.filter((t) => t.zone === "warm").length;
    const moved = latest?.comparison?.moved
      ?? latest?.summary?.movedFromPrevious
      ?? (lastJob?.result?.movedFromPrevious ?? null);
    const delta = lateRsvpDelta(confirmed, approvedSeated);
    const stages = buildPipeline({
      confirmed,
      pending: a?.attendance.pending ?? 0,
      tables: tables.length,
      accessibleTables,
      constraints: constraints.length,
      feuds,
      jobStatus: lastJob?.status ?? null,
      jobRuntimeMs: lastJob?.result?.metrics?.runtimeMs ?? null,
      planVersion: latest?.version ?? null,
      planStatus: latest?.status ?? null,
      moved,
      approvedSeated,
      approvedVersion: approved?.version ?? a?.seating.approvedVersion ?? null,
      checkedIn,
    });
    return {
      lastJob, latest, approved, confirmed, approvedSeated, checkedIn, feuds,
      accessibleTables, warmTables, moved, delta, stages,
    };
  }, [a, tables, constraints, guests, jobs, plans]);

  if (!wid) {
    return (
      <EmptyState
        icon={<Target size={36} />}
        title="Pick a wedding first"
        body="Create or open a wedding on the Dashboard. The solution map reads its live data."
        action={<Link href="/dashboard" className="btn-primary">Open the Dashboard</Link>}
      />
    );
  }
  if (analyticsApi.error) {
    return <ErrorNote message={analyticsApi.error} onRetry={analyticsApi.refresh} />;
  }
  if (!a) return <Spinner label="Reading live pipeline state…" />;

  const c = a.comfort;
  const d = derived;
  const lastJob = d.lastJob;
  const planHref = d.latest ? `/plans/${d.latest.version}` : "/venue";

  const hardCards = [
    {
      icon: Snowflake, tag: "SOFT COST", tone: "gold" as const,
      title: "Grandparents vs the draught",
      value: `${c.elderlyAtDraught} / ${c.elderlyTotal}`,
      label: "elderly guests in the draught corridor",
      body: "Warm tables get a comfort bonus. The cold draught corridor is penalised.",
    },
    {
      icon: Accessibility, tag: "HARD RULE", tone: "forest" as const,
      title: "Wheelchairs vs access",
      value: `${c.wheelchairSeatedAccessible} / ${c.wheelchairTotal}`,
      label: "seated at accessible tables",
      body: "A wheelchair guest can only sit at an accessible table. No score can buy an exception.",
    },
    {
      icon: HeartHandshake, tag: "HARD RULE", tone: "forest" as const,
      title: "Two uncles, one wedding",
      value: `${d.feuds}`,
      label: "pairs required to sit apart",
      body: "Separation is a hard rule. The optimizer and the validator both check it.",
    },
    {
      icon: Clock, tag: "STABILITY", tone: "berry" as const,
      title: "The last-minute RSVP",
      value: d.delta > 0 ? `+${d.delta}` : `${d.moved ?? 0} moved`,
      label: d.delta > 0
        ? "new guests since the approved plan"
        : d.latest && d.latest.version > 1
          ? `in plan v${d.latest.version}`
          : "in the first plan",
      body: "The solver prefers open seats to avoid moving guests.",
    },
  ];

  return (
    <div className="space-y-7">
      <SectionTitle
        title="Solution map"
        subtitle="Explore the seating rules and review the latest plan."
        right={
          <div className="flex flex-wrap gap-2">
            <a href={planHref} className="btn-ghost text-sm">
              <Box size={15} /> Open 3D hall
            </a>
            <Link href="/optimizer" className="btn-primary text-sm">
              <Sparkles size={15} /> Optimizer
            </Link>
          </div>
        }
      />

      {/* ======================== 1 · THE HARD PART ======================= */}
      <section>
        <div className={SECTION_LABEL}>1 · The hard part, decoded</div>
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mt-3">
          {hardCards.map((card) => (
            <Card key={card.title} className="p-5 flex flex-col">
              <div className="flex items-center justify-between">
                <div className={`w-10 h-10 rounded-2xl grid place-items-center ${
                  card.tone === "gold" ? "bg-gold/12 text-gold-deep"
                  : card.tone === "forest" ? "bg-forest/10 text-forest"
                  : "bg-berry/10 text-berry"}`}>
                  <card.icon size={19} />
                </div>
                <span className={`text-[9.5px] font-semibold tracking-[0.14em] uppercase px-2 py-0.5 rounded-full border ${
                  card.tone === "gold" ? "border-gold/30 text-gold-deep bg-gold/5"
                  : card.tone === "forest" ? "border-forest/25 text-forest bg-forest/5"
                  : "border-berry/25 text-berry bg-berry/5"}`}>
                  {card.tag}
                </span>
              </div>
              <div className="font-display text-[32px] leading-none mt-4">{card.value}</div>
              <div className="text-[11.5px] text-warmgrey mt-1.5">{card.label}</div>
              <div className="mt-4 pt-3 border-t border-champagne/60">
                <div className="text-sm font-medium">{card.title}</div>
                <p className="text-[12.5px] text-warmgrey mt-1 leading-relaxed">{card.body}</p>
              </div>
            </Card>
          ))}
        </div>

        <div className="mt-4 rounded-2xl bg-midnight text-ivory border border-gold/25 px-5 py-4 relative overflow-hidden">
          <div className="absolute inset-0 blueprint-grid opacity-60" />
          <div className="relative flex flex-col md:flex-row md:items-center gap-3 md:gap-6">
            <div className="font-display text-[17px] text-champagne md:flex-1">
              The catch: {d.warmTables} of {tables.length} tables are in the warm zone — everyone wants them.
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] shrink-0">
              {["Hard rules first", "Then lowest soft cost", "Re-check every seat"].map((s, i) => (
                <span key={s} className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 border border-champagne/20 px-2.5 py-1 text-ivory/80">
                  <span className="text-champagne font-mono">{i + 1}</span> {s}
                </span>
              ))}
            </div>
          </div>
        </div>

        </section>

      {/* ======================== 2 · THE HALL IN 3D ====================== */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={SECTION_LABEL}>2 · The hall in 3D — live model</div>
          <a href={planHref} className="text-xs text-gold-deep hover:underline inline-flex items-center gap-1">
            Rotate, zoom and click guests <ArrowRight size={12} />
          </a>
        </div>
        <div className="mt-3 grid lg:grid-cols-[1fr_260px] gap-4 items-stretch">
          <div>
            {tables.length ? <Venue3D
              tables={tables}
              plan={planDetail}
              guests={guests}
              onGuestClick={id=>setTableId(planDetail?.assignments[id] ?? null)}
              showPresets
              selectedTable={tableId}
              onTableClick={(tid) => setTableId(tid)}
              className="h-[460px] sm:h-[570px]"
            /> : <Link className="btn-ghost" href="/venue">Set up tables</Link>}
            {tableId && (
              <TableInfoCard
                className="mt-3"
                tableId={tableId}
                tables={tables}
                plan={planDetail}
                guests={guests}
                movedGuests={planDetail?.comparison?.movedGuests || []}
                onClose={() => setTableId(null)}
                compact
              />
            )}
            <div className="mt-2 text-[11px] text-warmgrey">
              Rotate the glasshouse, try a camera preset, then click any table for its table information.
            </div>
          </div>
          <Card className="p-5 text-sm">
            <div className="font-display text-lg">What you see</div>
            <ul className="mt-3 space-y-2.5 text-[13px] text-warmgrey">
              <li className="flex gap-2">
                <span className="mt-1.5 w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                <span><b className="text-charcoal">Warm zone</b> — glowing heaters along the right wall.</span>
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                <span><b className="text-charcoal">Draught corridor</b> — cold air and snow by the entrance.</span>
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <span><b className="text-charcoal">Accessible tables</b> — green ring on the floor.</span>
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 w-2 h-2 rounded-full bg-gold shrink-0" />
                <span><b className="text-charcoal">Guests</b> — seated figures. Orange means moved in the latest plan.</span>
              </li>
            </ul>
          </Card>
        </div>
      </section>

      {/* ======================== 3 · LIVE PIPELINE ====================== */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={SECTION_LABEL}>3 · Pipeline — live status</div>
          <span className="text-[11px] text-warmgrey hidden sm:inline">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-gold mr-1 align-middle" />
            Live numbers from this wedding
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2 mt-3">
          {d.stages.map((s, i) => (
            <a key={s.id} href={s.href}
              className={`rounded-xl border p-3 transition-colors hover:brightness-[0.99] ${STATE_STYLE[s.state]}`}>
              <div className="flex items-center justify-between">
                <span className={`w-5 h-5 rounded-full grid place-items-center text-[10px] font-semibold ${STATE_DOT[s.state]}`}>
                  {s.state === "done" ? "✓" : s.step.replace(/^0/, "")}
                </span>
                {i === d.stages.length - 1 && s.state === "done" && (
                  <CheckCircle2 size={13} className="text-forest" />
                )}
              </div>
              <div className="font-medium text-[12.5px] mt-2 leading-snug">{s.title}</div>
              <div className="text-[11px] text-warmgrey mt-0.5 break-words leading-snug">{s.detail}</div>
            </a>
          ))}
        </div>

        <Card className="mt-3 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[17px] flex items-center gap-2">
              <Layers size={16} className="text-forest" /> Inside one optimization run
              <span className="text-xs font-sans font-normal text-warmgrey">
                AWS Step Functions · same steps inline in local mode
              </span>
            </h3>
            {lastJob && (
              <div className="text-[11.5px] text-warmgrey flex flex-wrap gap-x-4 gap-y-1">
                <span>Status <b className={lastJob.status === "FAILED" ? "text-ember" : "text-forest"}>{lastJob.status}</b></span>
                {lastJob.result?.metrics?.runtimeMs != null && (
                  <span>Runtime <b className="text-charcoal">{(lastJob.result.metrics.runtimeMs / 1000).toFixed(2)}s</b></span>
                )}
                <span>{fmtAgo(lastJob.createdAt)}</span>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 mt-3">
            {SFN_STEPS.map(([id, label], i) => {
              const done = lastJob?.status === "SUCCEEDED";
              return (
                <div key={id}
                  className={`rounded-lg border px-2.5 py-2 text-[11.5px] ${
                    done ? "border-forest/30 bg-forest/[0.06] text-forest"
                    : "border-champagne/60 bg-white text-warmgrey"}`}>
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span>{done ? "✓" : i + 1}</span>
                    <span className="truncate">{label}</span>
                  </div>
                  <div className="text-[9.5px] font-mono opacity-60 mt-0.5 truncate">{id}</div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      {/* ======================== 4 · AWS ARCHITECTURE ==================== */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={SECTION_LABEL}>4 · AWS architecture</div>
          <span className="text-[11px] text-warmgrey">
            One SAM template · <span className="font-mono">infrastructure/template.yaml</span>
          </span>
        </div>
        <div className="mt-3">
          <AwsArchitecture compact />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-3 text-[12px] text-warmgrey">
          <span className="inline-flex items-center gap-1.5">
            <BadgeCheck size={14} className="text-forest" /> Exports bucket is private (pre-signed links only)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <BadgeCheck size={14} className="text-forest" /> Every request is scoped to your wedding
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ArrowRight size={14} className="text-forest" /> Deploy guide: docs/DEPLOY_FROM_ZERO.md
          </span>
        </div>
      </section>
    </div>
  );
}
