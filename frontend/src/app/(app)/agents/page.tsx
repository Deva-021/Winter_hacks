"use client";
/**
 * Agent Control Center — the multi-agent map (refer.txt §2, §4-screen-04).
 *
 * Honest multi-agent architecture: each "agent" below is a REAL module of
 * this system (deterministic service, not a chatbot) — the orchestrator
 * is API Gateway + Step Functions, and everything shown on this page
 * (statuses, metrics, traces, approvals, activity) comes from the live
 * wedding data. Deterministic algorithms assign seats; agents are the
 * telemetry of those modules.
 */
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type {
  ActivityEvent, Analytics, Constraint, Guest, Job, PlanSummary, VenueTable,
} from "@/lib/types";
import { Card, ErrorNote, SectionTitle, Spinner } from "@/components/ui";
import { fmtAgo } from "@/lib/format";
import { BadgeCheck, Bot, CircleDot, Play } from "lucide-react";

const W = 920, H = 560, CX = W / 2, CY = H / 2 + 6;

interface AgentNode {
  id: string; label: string; short: string; detail: string;
  status: "ok" | "busy" | "pending" | "idle";
  metric: string; metricLabel: string;
}

const STATUS_COLOR: Record<AgentNode["status"], string> = {
  ok: "#3D6B4C", busy: "#1F3D2B", pending: "#B08D3E", idle: "#9C968A",
};

export default function AgentCenterPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const { data, refresh, error } = useApi<Analytics>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/analytics`) : null),
    [wid]);
  const { data: guestsData } = useApi<{ guests: Guest[] }>(
    async () => (wid ? api.guestDirectory(wid) : null),
    [wid]);
  const { data: consData } = useApi<{ constraints: Constraint[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/constraints`) : null),
    [wid]);
  const { data: tablesData } = useApi<{ tables: VenueTable[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/tables`) : null),
    [wid]);
  const { data: jobsData } = useApi<{ jobs: Job[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/optimization/jobs`) : null),
    [wid]);
  const { data: plansData, refresh: refreshPlans } = useApi<{ plans: PlanSummary[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/plans`) : null),
    [wid]);
  const { data: activityData } = useApi<{ activity: ActivityEvent[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/activity`) : null),
    [wid]);

  const guests = guestsData?.guests || [];
  const constraints = consData?.constraints || [];
  const jobs = jobsData?.jobs || [];
  const lastJob = jobs[0];
  const pendingPlans = (plansData?.plans || []).filter(
    (p) => p.status === "draft");

  const checkedIn = useMemo(
    () => guests.filter((g) => (g.checkedInAt ?? 0) > 0).length, [guests]);
  const feuds = constraints.filter(
    (c) => c.type === "separate" && c.enabled !== false).length;

  // the agents map to REAL modules — metrics from live data
  const agents: AgentNode[] = useMemo(() => {
    const c = data?.comfort;
    return [
      {
        id: "guest", label: "Guest Intelligence", short: "Guests",
        detail: "CRM, households, CSV import, duplicate detection — the guest module.",
        status: guests.length ? "ok" : "idle",
        metric: String(guests.length), metricLabel: "guest records",
      },
      {
        id: "solver", label: "Seating Optimization", short: "Solver",
        detail: "Hard constraints enforced, soft preferences optimised (simulated annealing + stability anchoring).",
        status: !lastJob ? "idle"
          : lastJob.status === "RUNNING" ? "busy"
          : lastJob.status === "SUCCEEDED" ? "ok" : "pending",
        metric: lastJob?.result?.score != null
          ? String(Math.round(lastJob.result.score)) : "—",
        metricLabel: "last soft score",
      },
      {
        id: "relationship", label: "Relationship Intelligence", short: "Rules",
        detail: "Together / apart / nearby rules, household cohesion, confidential feud management.",
        status: constraints.length ? "ok" : "idle",
        metric: String(constraints.length), metricLabel: `rules (${feuds} feuds)`,
      },
      {
        id: "venue", label: "Venue Intelligence", short: "Venue",
        detail: "Floor plan, table shapes and capacity, thermal zones (warm / neutral / draught).",
        status: tablesData?.tables.length ? "ok" : "idle",
        metric: String(tablesData?.tables.length || 0), metricLabel: "tables mapped",
      },
      {
        id: "access", label: "Accessibility", short: "Access",
        detail: "Wheelchair users hard-assigned to accessible tables; elderly kept out of the draught corridor.",
        status: !c ? "idle" : c.wheelchairSeatedAccessible === c.wheelchairTotal
          ? "ok" : "pending",
        metric: c ? `${c.wheelchairSeatedAccessible}/${c.wheelchairTotal}` : "—",
        metricLabel: "accessible seats",
      },
      {
        id: "liveops", label: "Live Operations", short: "Live ops",
        detail: "Arrival check-in, cancellations, stability-aware re-optimization on RSVP changes.",
        status: checkedIn ? "ok" : "idle",
        metric: String(checkedIn), metricLabel: "guests checked in",
      },
      {
        id: "analytics", label: "Analytics", short: "Analytics",
        detail: "Attendance, comfort, utilization, RSVP timeline, solver performance.",
        status: data ? "ok" : "idle",
        metric: data ? `${data.seating.seated}/${data.attendance.confirmed}` : "—",
        metricLabel: "seated",
      },
      {
        id: "comms", label: "Communication", short: "Comms",
        detail: "Invite links, RSVP confirmations, EventBridge-driven notifications (never sent without a human approving a plan).",
        status: (activityData?.activity || []).length ? "ok" : "idle",
        metric: String((activityData?.activity || []).length),
        metricLabel: "events delivered",
      },
    ];
  }, [data, guests, constraints, tablesData, lastJob, checkedIn, activityData, feuds]);

  if (error) return <ErrorNote message={error} onRetry={refresh} />;
  if (!data && wid) return <Spinner label="Waking the agents…" />;

  // hub-and-spoke layout (deterministic, ctrl.ai-style bezier edges)
  const pos = agents.map((_, i) => {
    const a = (i / agents.length) * Math.PI * 2 - Math.PI / 2;
    return { x: CX + Math.cos(a) * 318, y: CY + Math.sin(a) * 196 };
  });
  const sel = agents.find((a) => a.id === selected) || null;

  async function approve(v: number) {
    await api.post(`/api/v1/weddings/${wid}/plans/${v}/approve`, {});
    refreshPlans();
  }

  return (
    <div>
      <SectionTitle
        title="Agent Control Center"
        subtitle="Every agent is a real, deterministic module — this is live telemetry of what they did, not a chat simulation"
      />

      <Card className="p-4 mb-4">
        <button className="btn-primary" disabled={busy || !wid} onClick={async () => {
          setBusy(true);
          try {
            const report = await api.post<{text: string; source: string}>(`/api/v1/weddings/${wid}/briefing`);
            setBrief(`${report.source} ? ${report.text}`);
          } catch (err) {
            setBrief(err instanceof Error ? err.message : "Briefing unavailable");
          } finally {
            setBusy(false);
          }
        }}>{busy ? "Preparing briefing?" : "Prepare planner briefing"}</button>
        {brief && <p role="status" className="mt-3 text-sm">{brief}</p>}
      </Card>
      <div className="grid lg:grid-cols-[1.6fr_1fr] gap-4">
        {/* ---------------- agent map ---------------- */}
        <Card className="p-2 sm:p-4">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto">
            <defs>
              <radialGradient id="ac-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#B08D3E" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#B08D3E" stopOpacity="0" />
              </radialGradient>
            </defs>
            {/* edges */}
            {agents.map((a, i) => {
              const p = pos[i];
              const mx = (CX + p.x) / 2, my = (CY + p.y) / 2 - 34;
              const on = !selected || selected === a.id;
              return (
                <g key={`e-${a.id}`} opacity={on ? 1 : 0.25}>
                  <path d={`M${CX},${CY} Q${mx},${my} ${p.x},${p.y}`}
                    fill="none" stroke={STATUS_COLOR[a.status]}
                    strokeWidth={selected === a.id ? 3.4 : 1.8}
                    opacity={0.65} />
                  <circle cx={p.x} cy={p.y} r="4"
                    fill={STATUS_COLOR[a.status]} />
                </g>
              );
            })}
            {/* hub */}
            <g>
              <circle cx={CX} cy={CY} r="86" fill="url(#ac-glow)" />
              <circle cx={CX} cy={CY} r="64" fill="#1F3D2B" />
              <circle cx={CX} cy={CY} r="64" fill="none" stroke="#B08D3E"
                strokeWidth="2.5" />
              <text x={CX} y={CY - 8} textAnchor="middle" fontSize="26"
                fill="#B08D3E">⌾</text>
              <text x={CX} y={CY + 16} textAnchor="middle" fontSize="13.5"
                fill="#FBF8F2" fontWeight="600">Orchestrator</text>
              <text x={CX} y={CY + 32} textAnchor="middle" fontSize="9.5"
                fill="#C9A96A">API GATEWAY · STEP FUNCTIONS</text>
            </g>
            {/* agent nodes */}
            {agents.map((a, i) => {
              const p = pos[i];
              const on = !selected || selected === a.id;
              return (
                <g key={a.id} transform={`translate(${p.x} ${p.y})`}
                  onClick={() => setSelected(selected === a.id ? null : a.id)}
                  style={{ cursor: "pointer" }} opacity={on ? 1 : 0.35}>
                  <circle r="46" fill="#FFFFFF" stroke={STATUS_COLOR[a.status]}
                    strokeWidth={selected === a.id ? 3 : 1.8} />
                  <circle r="3.6" cx="34" cy="-34" fill={STATUS_COLOR[a.status]} />
                  <text y="-8" textAnchor="middle" fontSize="15.5"
                    fontWeight="700" fill="#26251F">{a.metric}</text>
                  <text y="7" textAnchor="middle" fontSize="8.6" fill="#6E6A5E">
                    {a.metricLabel.length > 16
                      ? a.metricLabel.slice(0, 15) + "…" : a.metricLabel}
                  </text>
                  <text y="24" textAnchor="middle" fontSize="9.5"
                    fill="#3D6B4C" fontWeight="600">{a.short}</text>
                  <title>{a.label}</title>
                </g>
              );
            })}
          </svg>
          {/* legend */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pb-1 text-[11px] text-warmgrey">
            {[
              ["ok", "healthy"], ["busy", "running"], ["pending", "needs attention"],
              ["idle", "no data yet"],
            ].map(([k, l]) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full"
                  style={{ background: STATUS_COLOR[k as AgentNode["status"]] }} />
                {l}
              </span>
            ))}
            <span className="ml-auto">click an agent for details</span>
          </div>
        </Card>

        {/* ---------------- right rail ---------------- */}
        <div className="space-y-4">
          {sel && (
            <Card className="p-5 border-gold/40">
              <div className="flex items-start gap-2.5">
                <Bot size={20} className="text-forest mt-0.5" />
                <div>
                  <h3 className="font-display text-lg leading-tight">{sel.label}</h3>
                  <div className="text-xs text-warmgrey mt-1">
                    <b className="text-charcoal">{sel.metric}</b> {sel.metricLabel}
                  </div>
                </div>
              </div>
              <p className="text-sm text-charcoal/80 mt-3">{sel.detail}</p>
            </Card>
          )}

          {/* approval queue */}
          <Card className="p-5">
            <h3 className="font-display text-lg mb-1 flex items-center gap-2">
              <BadgeCheck size={18} className="text-forest" /> Human approval
            </h3>
            <p className="text-xs text-warmgrey mb-3">
              Consequential changes never go live without an organizer
              approving them here.
            </p>
            {pendingPlans.length ? pendingPlans.map((p) => (
              <div key={p.version}
                className="flex items-center gap-3 rounded-xl border border-champagne/60 px-3 py-2.5 mb-2">
                <div className="flex-1 text-sm">
                  Plan v{p.version} <span className="text-warmgrey text-xs">
                    · {p.seated} seated</span>
                </div>
                <button className="btn-primary !py-1.5 !px-3 text-xs"
                  onClick={() => approve(p.version)}>
                  <Play size={12} /> Approve
                </button>
              </div>
            )) : (
              <div className="text-sm text-forest bg-forest/5 border border-forest/20 rounded-xl px-4 py-3">
                ✓ Nothing waiting — all generated plans are approved.
              </div>
            )}
          </Card>

          {/* agent activity feed */}
          <Card className="p-5">
            <h3 className="font-display text-lg mb-3 flex items-center gap-2">
              <CircleDot size={16} className="text-gold-deep" /> Agent activity
            </h3>
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {(activityData?.activity || []).slice(0, 14).map((e, i) => (
                <div key={i} className="flex gap-2.5 text-sm">
                  <span className="text-[10px] text-warmgrey shrink-0 pt-0.5 w-12 text-right">
                    {fmtAgo(e.ts)}
                  </span>
                  <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                    e.kind === "checkin" ? "bg-forest"
                    : e.kind === "rsvp" ? "bg-gold" : "bg-champagne"}`} />
                  <span className="text-charcoal/85">{e.message}</span>
                </div>
              ))}
              {!(activityData?.activity || []).length && (
                <div className="text-sm text-warmgrey">No agent activity yet.</div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* ---------------- workflow trace ---------------- */}
      <Card className="p-6 mt-4">
        <h3 className="font-display text-lg mb-1">Orchestrated workflow trace</h3>
        <p className="text-xs text-warmgrey mb-4">
          The pipeline Step Functions runs for every optimization job (the
          local runner executes the identical steps).
        </p>
        {(() => {
          const steps = [
            ["load_data", "Load guests · tables · constraints"],
            ["validate_inputs", "Validate inputs"],
            ["solve", "Solve (simulated annealing)"],
            ["validate_solution", "Independent re-validation"],
            ["compare_plans", "Compare with previous plan"],
            ["persist", "Persist plan + job result"],
          ];
          const failed = lastJob?.status === "FAILED";
          const stage = lastJob?.stage || "";
          const stageIdx = steps.findIndex(([s]) => s === stage);
          return (
            <div>
              <div className="flex flex-wrap gap-2">
                {steps.map(([s, label], i) => {
                  const done = lastJob?.status === "SUCCEEDED"
                    || (lastJob?.status === "FAILED" && i < stageIdx);
                  const active = lastJob?.status === "FAILED" && s === stage;
                  return (
                    <div key={s}
                      className={`flex-1 min-w-[150px] rounded-xl border px-3 py-2.5 text-xs ${
                        done ? "border-forest/30 bg-forest/5 text-forest"
                        : active ? "border-ember/40 bg-ember/5 text-ember"
                        : "border-champagne/60 bg-white text-warmgrey"}`}>
                      <div className="flex items-center gap-1.5 font-semibold">
                        <span>{done ? "✓" : active ? "✗" : i + 1}</span>
                        <span className="truncate">{label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
              {lastJob ? (
                <div className="flex flex-wrap gap-x-6 gap-y-1.5 mt-4 text-xs text-warmgrey">
                  <span>Job <b className="font-mono text-charcoal">
                    {lastJob.jobId.slice(-10)}</b></span>
                  {lastJob.result?.metrics?.engine && <span>Engine <b>{String(lastJob.result.metrics.engine)}</b></span>}
                  <span>Status <b className={failed ? "text-ember" : "text-forest"}>
                    {lastJob.status}</b></span>
                  {lastJob.result?.score != null && (
                    <span>Score <b className="text-charcoal">
                      {Math.round(lastJob.result.score)}</b></span>
                  )}
                  {lastJob.result?.metrics?.runtimeMs != null && (
                    <span>Runtime <b className="text-charcoal">
                      {(lastJob.result.metrics.runtimeMs / 1000).toFixed(1)}s</b></span>
                  )}
                  {lastJob.result?.movedFromPrevious != null && (
                    <span>Moved <b className="text-charcoal">
                      {lastJob.result.movedFromPrevious}</b></span>
                  )}
                  {lastJob.executionArn && (
                    <span className="truncate">Step Functions execution
                      <b className="font-mono ml-1">
                        {lastJob.executionArn.split(":").pop()}</b></span>
                  )}
                </div>
              ) : (
                <div className="text-sm text-warmgrey mt-3">
                  No optimization runs yet — start one from the Optimizer.
                </div>
              )}
            </div>
          );
        })()}
      </Card>
    </div>
  );
}
