"use client";
/**
 * Analytics — the insights hub. Five views, all driven by real wedding
 * data: overview, comfort & accessibility (winter metrics), the RSVP
 * timeline, solver performance, and the interactive relationship graph.
 */
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type {
  Analytics, Constraint, Guest, PlanSummary, SeatingPlan, VenueTable,
} from "@/lib/types";
import { Card, ErrorNote, SectionTitle, Spinner } from "@/components/ui";
import {
  BarRow, CHART, Donut, LegendDot, LineChart, ProgressRing, StackedBar,
} from "@/components/charts";
import RelationshipGraph from "@/components/RelationshipGraph";
import { fmtAgo } from "@/lib/format";

const TABS = ["Overview", "Comfort & access", "RSVP timeline", "Solver runs", "Relationship graph"] as const;
type Tab = (typeof TABS)[number];

export default function AnalyticsPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const [tab, setTab] = useState<Tab>("Overview");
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
  const { data: plansData } = useApi<{ plans: PlanSummary[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/plans`) : null),
    [wid]);
  const latestVersion = plansData?.plans?.[0]?.version;
  const { data: planData } = useApi<SeatingPlan | null>(
    async () => (wid && latestVersion
      ? api.get(`/api/v1/weddings/${wid}/plans/${latestVersion}`)
      : null),
    [wid, latestVersion]);

  // zone distribution — client-derived from the venue
  const zoneStats = useMemo(() => {
    const z: Record<string, { tables: number; seats: number }> = {
      warm: { tables: 0, seats: 0 }, neutral: { tables: 0, seats: 0 },
      draught: { tables: 0, seats: 0 },
    };
    (tablesData?.tables || []).forEach((t) => {
      const bucket = z[t.zone] || z.neutral;
      bucket.tables += 1;
      bucket.seats += t.capacity;
    });
    return z;
  }, [tablesData]);

  // cumulative attending over RSVP events
  const rsvpPoints = useMemo(() => {
    let run = 0;
    return (data?.rsvpTimeline || []).map((t, i) => {
      run += t.attending;
      return {
        x: i,
        y: run,
        label: `${t.household}: ${t.attending} attending${t.plusOnes ? ` (+${t.plusOnes})` : ""}`,
      };
    });
  }, [data?.rsvpTimeline]);

  const perfPoints = useMemo(
    () => [...(data?.history || [])].reverse().map((h, i) => ({
      x: i, y: Math.round(h.score ?? 0),
      label: `${h.jobId}: score ${h.score} · ${(h.runtimeMs ?? 0) / 1000}s`,
    })),
    [data?.history]);

  if (error) return <ErrorNote message={error} onRetry={refresh} />;
  if (!data) return <Spinner label="Crunching real numbers…" />;

  const a = data.attendance;
  const s = data.seating;
  const c = data.comfort;

  return (
    <div>
      <SectionTitle
        title="Insights & visualization"
        subtitle={`Real data from your wedding · latest plan v${s.planVersion ?? "—"} (${s.planStatus ?? "none"})`}
      />

      {/* tabs */}
      <div className="flex flex-wrap gap-1.5 mb-5">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-3.5 py-2 rounded-xl text-sm transition-colors ${
              tab === t
                ? "bg-forest text-ivory font-medium"
                : "bg-white/70 border border-champagne text-charcoal hover:bg-sand"
            }`}>
            {t}
          </button>
        ))}
      </div>

      {/* ============================== OVERVIEW ============================ */}
      {tab === "Overview" && (
        <div className="space-y-4">
          <div className="grid lg:grid-cols-3 gap-4">
            <Card className="p-6 flex items-center gap-6">
              <Donut parts={[
                { label: "Confirmed", value: a.confirmed, color: CHART.forest },
                { label: "Pending", value: a.pending, color: CHART.goldSoft },
                { label: "Declined", value: a.declined, color: CHART.berry },
              ]} centerLabel="GUESTS" />
              <div className="space-y-2.5 text-sm">
                {[
                  ["Confirmed", a.confirmed, CHART.forest],
                  ["Pending", a.pending, CHART.goldSoft],
                  ["Declined", a.declined, CHART.berry],
                ].map(([l, v, col]) => (
                  <div key={l as string} className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: col as string }} />
                    <span className="text-warmgrey">{l as string}</span>
                    <b className="ml-auto">{v as number}</b>
                  </div>
                ))}
                <div className="text-xs text-warmgrey pt-1.5 border-t border-champagne/60">
                  {((a.confirmed / Math.max(1, a.total)) * 100).toFixed(0)}% response rate
                </div>
              </div>
            </Card>

            <Card className="p-6 flex flex-col items-center justify-center">
              <ProgressRing value={s.seated} max={Math.max(1, a.confirmed)}
                size={120} color={s.unseated ? CHART.ember : CHART.forest}
                label="confirmed seated" />
              <div className="text-sm mt-3 text-center">
                <b>{s.seated}</b> seated
                {s.unseated > 0
                  ? <> · <span className="text-ember font-medium">{s.unseated} awaiting a plan</span></>
                  : <> · <span className="text-forest">fully seated</span></>}
              </div>
              <div className="text-xs text-warmgrey mt-1">
                {s.tablesUsed}/{s.utilization.length} tables · {s.totalSeats} seats total
              </div>
            </Card>

            <Card className="p-6">
              <h3 className="font-display text-lg mb-4">Venue mix</h3>
              <StackedBar height={16} segments={[
                { label: "warm", value: zoneStats.warm.tables, color: CHART.gold },
                { label: "neutral", value: zoneStats.neutral.tables, color: CHART.soft },
                { label: "draught", value: zoneStats.draught.tables, color: CHART.berry },
              ]} />
              <div className="grid grid-cols-3 gap-2 text-center mt-5 text-xs">
                {Object.entries(zoneStats).map(([z, v]) => (
                  <div key={z}>
                    <div className="font-display text-xl text-charcoal">{v.tables}</div>
                    <div className="text-warmgrey capitalize">{z} tables</div>
                  </div>
                ))}
              </div>
              <div className="text-xs text-warmgrey mt-3">
                Avg occupancy <b>{s.avgOccupancy}</b> guests/table
              </div>
            </Card>
          </div>

          <Card className="p-6">
            <h3 className="font-display text-lg mb-4">Table utilization</h3>
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {s.utilization.map((u) => (
                <BarRow key={u.tableId} label={u.name} value={u.seated}
                  max={u.capacity} hint={`${u.seated}/${u.capacity}`}
                  color={u.zone === "warm" ? CHART.gold
                    : u.zone === "draught" ? CHART.berry : CHART.soft} />
              ))}
              {!s.utilization.length && (
                <div className="text-sm text-warmgrey">Generate a plan to see utilization.</div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* ========================= COMFORT & ACCESS ========================= */}
      {tab === "Comfort & access" && (
        <div className="grid lg:grid-cols-2 gap-4">
          <Card className="p-6">
            <h3 className="font-display text-lg mb-1">Winter comfort</h3>
            <p className="text-xs text-warmgrey mb-5">
              Elderly guests at draught-zone tables is the one metric the
              solver works hardest to keep at zero.
            </p>
            <div className="space-y-4">
              <div>
                <div className="text-sm mb-2">
                  Elderly seating{" "}
                  <span className="text-warmgrey">({c.elderlyTotal} elderly guests)</span>
                </div>
                <div className="space-y-2">
                  <BarRow label="At warm tables" value={c.elderlyAtWarm}
                    max={Math.max(1, c.elderlyTotal)}
                    hint={`${c.elderlyAtWarm}/${c.elderlyTotal}`} color={CHART.forest} />
                  <BarRow label="At draught" value={c.elderlyAtDraught}
                    max={Math.max(1, c.elderlyTotal)}
                    hint={`${c.elderlyAtDraught}/${c.elderlyTotal}`} color={CHART.ember} />
                </div>
              </div>
              <div>
                <div className="text-sm mb-2">Wheelchair seating (hard rule)</div>
                <BarRow label="At accessible tables" value={c.wheelchairSeatedAccessible}
                  max={Math.max(1, c.wheelchairTotal)}
                  hint={`${c.wheelchairSeatedAccessible}/${c.wheelchairTotal}`}
                  color={CHART.forest} />
              </div>
            </div>
            <div className={`mt-5 rounded-xl px-4 py-3 text-sm border ${
              c.elderlyAtDraught === 0
                ? "bg-forest/5 border-forest/20 text-forest"
                : "bg-ember/5 border-ember/25 text-ember"}`}>
              {c.elderlyAtDraught === 0
                ? "✓ No elderly guest is seated in the draught corridor."
                : `⚠ ${c.elderlyAtDraught} elderly guest(s) in the draught — add warm tables or re-run.`}
            </div>
          </Card>

          <Card className="p-6">
            <h3 className="font-display text-lg mb-4">Occupancy distribution</h3>
            {s.utilization.length ? (
              <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                {s.utilization.map((u) => (
                  <div key={u.tableId} className="flex items-center gap-3 text-xs">
                    <span className="w-24 shrink-0 truncate text-warmgrey">{u.name}</span>
                    <div className="flex-1 h-4 bg-sand rounded overflow-hidden relative">
                      <div className="h-full" style={{
                        width: `${u.fill}%`,
                        background: u.zone === "warm" ? CHART.gold
                          : u.zone === "draught" ? CHART.berry : CHART.soft,
                      }} />
                    </div>
                    <span className="w-12 text-right font-mono">{u.fill}%</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-sm text-warmgrey">No plan yet.</div>
            )}
            <div className="flex flex-wrap gap-4 mt-4">
              <LegendDot color={CHART.gold} label="warm zone" />
              <LegendDot color={CHART.soft} label="neutral" />
              <LegendDot color={CHART.berry} label="draught" />
            </div>
          </Card>
        </div>
      )}

      {/* ============================ RSVP TIMELINE ========================= */}
      {tab === "RSVP timeline" && (
        <div className="space-y-4">
          <Card className="p-6">
            <h3 className="font-display text-lg mb-1">Cumulative attending</h3>
            <p className="text-xs text-warmgrey mb-4">
              Each step is one household response (hover the dots for details).
              Late responses after an approved plan are what trigger
              stability-aware re-optimization.
            </p>
            <LineChart points={rsvpPoints} yLabel="guests attending" dotLabels
              color={CHART.forest} />
          </Card>
          <Card className="p-6">
            <h3 className="font-display text-lg mb-4">Household responses</h3>
            {data.rsvpTimeline?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-warmgrey border-b border-champagne/60">
                      <th className="py-2 pr-4">When</th>
                      <th className="py-2 pr-4">Household</th>
                      <th className="py-2 pr-4">Attending</th>
                      <th className="py-2 pr-4">Plus-ones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.rsvpTimeline].reverse().map((t, i) => (
                      <tr key={i} className="border-b border-champagne/30">
                        <td className="py-2 pr-4 text-warmgrey">{fmtAgo(t.ts)}</td>
                        <td className="py-2 pr-4 font-mono text-xs">{t.household}</td>
                        <td className="py-2 pr-4">
                          <b className={t.attending ? "text-forest" : "text-warmgrey"}>
                            {t.attending}
                          </b>
                        </td>
                        <td className="py-2 pr-4">{t.plusOnes ? `+${t.plusOnes}` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-sm text-warmgrey">
                No RSVP responses recorded yet — share an invite link from
                Guests → Households.
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ============================ SOLVER RUNS =========================== */}
      {tab === "Solver runs" && (
        <div className="space-y-4">
          <Card className="p-6">
            <h3 className="font-display text-lg mb-1">Soft score across runs</h3>
            <p className="text-xs text-warmgrey mb-4">
              Lower is better. Spikes usually mean new constraints or RSVPs
              changed the problem.
            </p>
            <LineChart points={perfPoints} yLabel="soft cost" dotLabels
              color={CHART.gold} />
          </Card>
          <Card className="p-6">
            <h3 className="font-display text-lg mb-4">Run history</h3>
            {data.history.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-warmgrey border-b border-champagne/60">
                      <th className="py-2 pr-4">Job</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Score</th>
                      <th className="py-2 pr-4">Moved</th>
                      <th className="py-2 pr-4">Runtime</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((h) => (
                      <tr key={h.jobId} className="border-b border-champagne/30">
                        <td className="py-2 pr-4 font-mono text-xs">{h.jobId.slice(-8)}</td>
                        <td className="py-2 pr-4">{h.status === "SUCCEEDED" ? "✓ done" : h.status}</td>
                        <td className="py-2 pr-4">{h.score ?? "—"}</td>
                        <td className="py-2 pr-4">{h.moved ?? "—"}</td>
                        <td className="py-2 pr-4">
                          {h.runtimeMs !== undefined ? `${(h.runtimeMs / 1000).toFixed(1)}s` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-sm text-warmgrey">No runs yet.</div>
            )}
          </Card>
        </div>
      )}

      {/* ========================= RELATIONSHIP GRAPH ======================= */}
      {tab === "Relationship graph" && (
        <Card className="p-6">
          <h3 className="font-display text-lg mb-1">Guest relationship network</h3>
          <p className="text-xs text-warmgrey mb-4">
            Nodes are confirmed guests clustered by household; edges are the
            seating rules. Dashed red edges are the “never together” pairs —
            the solver keeps them on different tables.
          </p>
          <RelationshipGraph
            guests={guestsData?.guests || []}
            constraints={consData?.constraints || []}
            plan={planData}
            tables={tablesData?.tables || []}
          />
        </Card>
      )}
    </div>
  );
}
