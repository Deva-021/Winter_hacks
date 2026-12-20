"use client";
/**
 * Plan view — the flagship screen: interactive seating chart on the floor
 * plan, per-guest explanations, stability comparison vs the previous plan,
 * approve action and a manual "move guest" mode with live validation.
 */
import { useParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, BadgeCheck, Box, Info, Map as MapIcon, Save, Search, Table2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type { Guest, SeatingPlan, VenueTable } from "@/lib/types";
import { seatedCountByTable } from "@/lib/tableInfo";
import FloorCanvas from "@/components/FloorCanvas";
import Venue3D from "@/components/Venue3D";
import TableInfoCard from "@/components/TableInfoCard";
import {
  Badge, Card, ErrorNote, SectionTitle, Spinner, Toast,
} from "@/components/ui";

export default function PlanPage() {
  const params = useParams<{ version: string }>();

  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const [pathKey,setPathKey] = useState("");
  useEffect(() => { setPathKey(window.location.pathname.split("/").filter(Boolean).pop() || ""); }, []);
  const version = params?.version === "view" ? pathKey : params?.version || "";

  const { data: plan, refresh, error } = useApi<SeatingPlan>(
    async () => (wid && version
      ? api.get(`/api/v1/weddings/${wid}/plans/${version}`) : null),
    [wid, version]);
  const { data: guestsData } = useApi<{ guests: Guest[] }>(
    async () => (wid ? api.guestDirectory(wid) : null), [wid]);
  const { data: tablesData } = useApi<{ tables: VenueTable[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/tables`) : null), [wid]);

  const [selectedGuest, setSelectedGuest] = useState<string | null>(null);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [manualTarget, setManualTarget] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<{ m: string; k: "ok" | "err" } | null>(null);
  const [busy, setBusy] = useState(false);
  // 3D hall is the default view; the 2D floor map stays one click away (and is
  // the automatic fallback when WebGL is not available).
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [webglOk, setWebglOk] = useState(true);

  const guests = guestsData?.guests || [];
  const tables = tablesData?.tables || [];
  const guestName = useMemo(() => {
    const m: Record<string, string> = {};
    guests.forEach((g) => (m[g.guestId] = g.name));
    return m;
  }, [guests]);

  // moved guests (vs previous approved plan) get highlighted on the canvas
  const movedSet = useMemo(
    () => new Set(plan?.comparison?.movedGuests || []), [plan]);
  const movedGuests = useMemo(() => plan?.comparison?.movedGuests || [], [plan]);
  const seatedByTable = useMemo(() => seatedCountByTable(plan), [plan]);

  function openTable(tableId: string | null) {
    setSelectedTable(tableId);
    if (tableId) setSelectedGuest(null);
  }

  function openGuest(guestId: string) {
    setSelectedGuest(guestId);
    if (manualMode) setManualTarget(guestId);
  }

  async function approve() {
    if (!plan || !wid) return;
    if (!confirm(`Approve this seating plan? It becomes the anchoring plan for future runs.`)) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/weddings/${wid}/plans/${plan.version}/approve`);
      refresh();
      setToast({ m: `Plan v${plan.version} approved`, k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  async function moveGuestTo(tableId: string, guestId=manualTarget) {
    if (!plan || !manualMode || busy || !guestId || !wid || plan.assignments[guestId]===tableId) return;
    setBusy(true);
    try {
      const assignments = { ...plan.assignments };
      assignments[guestId] = tableId;
      const res = await api.patch<SeatingPlan>(
        `/api/v1/weddings/${wid}/plans/${plan.version}/assignments`,
        { assignments });
      window.location.replace(`/plans/${res.version}`);
      setToast({
        m: `Saved as draft v${res.version} — hard constraints validated ✓`,
        k: "ok",
      });
      setManualTarget(null);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Failed";
      setToast({ m: `Move rejected: ${msg}`, k: "err" });
      setManualTarget(null);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <ErrorNote message={error} onRetry={refresh} />;
  if (!plan) return <Spinner label="Loading plan…" />;

  const sel = selectedGuest
    ? {
        guest: guests.find((g) => g.guestId === selectedGuest),
        table: tables.find((t) => t.tableId === plan.assignments[selectedGuest]),
      }
    : null;

  const breakdown = Object.entries(plan.score?.breakdown || {});

  return (
    <div>
      <SectionTitle
        title="Seating plan"
        subtitle={`${plan.summary?.seated ?? Object.keys(plan.assignments).length} guests seated · ${
          plan.origin === "manual-edit" ? "manual edit" : "optimizer"} · score ${plan.score?.total ?? "—"}`}
        right={
          <div className="flex gap-2">
            {plan.status === "draft" ? (
              <button className="btn-primary text-sm" onClick={approve} disabled={busy}>
                <BadgeCheck size={15} /> Approve plan
              </button>
            ) : (
              <Badge className="bg-forest/10 text-forest border-forest/25 text-sm !px-3 !py-1.5">
                {plan.status}
              </Badge>
            )}
          </div>
        }
      />

      {/* stability comparison strip */}
      {plan.comparison && plan.comparison.previousVersion ? (
        <Card className="p-4 mb-4 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
          <div>
            <div className="text-xs uppercase tracking-wide text-warmgrey">Compared with plan {plan.comparison.previousVersion}</div>
            <div className="font-display text-2xl mt-0.5">
              <span className="text-forest">{plan.comparison.kept}</span>
              <span className="text-warmgrey text-lg"> kept · </span>
              <span className="text-ember">{plan.comparison.moved}</span>
              <span className="text-warmgrey text-lg"> moved</span>
            </div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide text-warmgrey">Tables affected</div>
            <div className="font-display text-2xl mt-0.5">{plan.comparison.tablesAffected ?? "—"}</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide text-warmgrey">Stability ratio</div>
            <div className="font-display text-2xl mt-0.5">
              {((plan.comparison.stabilityRatio ?? 0) * 100).toFixed(1)}%
            </div>
          </div>
          {plan.comparison.added != null && <div>
            <div className="text-xs uppercase tracking-wide text-warmgrey">Guest list changes</div>
            <div className="font-display text-xl">{plan.comparison.added} joined &middot; {plan.comparison.departed ?? 0} left</div>
          </div>}
          {movedSet.size > 0 && (
            <div className="text-xs text-warmgrey max-w-sm">
              Moved guests are <span className="text-ember font-semibold">orange</span> in
              the hall. Click any guest for the reason they moved.
            </div>
          )}
        </Card>
      ) : null}

      <div className="grid xl:grid-cols-[1fr_320px] gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-warmgrey" />
              <input
                className="input !pl-8 !py-1.5 text-sm"
                placeholder="Find a guest in the hall…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {search.trim() && (
              <button className="btn-ghost text-xs" onClick={() => setSearch("")}>
                clear
              </button>
            )}
            <div className="relative">
              <Table2 size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-warmgrey pointer-events-none" />
              <select
                aria-label="Open table information"
                className="input !pl-8 !py-1.5 text-sm max-w-[220px]"
                value={selectedTable || ""}
                onChange={(e) => openTable(e.target.value || null)}
              >
                <option value="">Table information…</option>
                {tables.map((t) => (
                  <option key={t.tableId} value={t.tableId}>
                    {t.name} — {seatedByTable[t.tableId] || 0}/{t.capacity}
                  </option>
                ))}
              </select>
            </div>
            {webglOk && (
              <div className="ml-auto inline-flex rounded-xl border border-champagne bg-white/70 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setView("3d")}
                  aria-pressed={view === "3d"}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] font-medium transition-colors ${
                    view === "3d" ? "bg-forest text-ivory" : "text-warmgrey hover:text-charcoal"
                  }`}>
                  <Box size={13} /> 3D hall
                </button>
                <button
                  type="button"
                  onClick={() => setView("2d")}
                  aria-pressed={view === "2d"}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] font-medium transition-colors ${
                    view === "2d" ? "bg-forest text-ivory" : "text-warmgrey hover:text-charcoal"
                  }`}>
                  <MapIcon size={13} /> Floor map
                </button>
              </div>
            )}
          </div>
          {view === "3d" && webglOk ? (
            <Venue3D
              tables={tables}
              plan={plan}
              guests={guests}
              selectedGuest={selectedGuest}
              selectedTable={selectedTable}
              search={search}
              onGuestClick={openGuest}
              onTableClick={(tid) => openTable(tid)}
              onError={() => { setWebglOk(false); setView("2d"); }}
              className="h-[480px] sm:h-[580px] xl:h-[640px]"
            />
          ) : (
            <FloorCanvas
              tables={tables}
              plan={plan}
              guestNames={guestName}
              selected={selectedTable}
              onSelect={(id) => openTable(id)}
              onGuestDrop={manualMode && !busy ? (gid,tid)=>void moveGuestTo(tid,gid) : undefined}
              highlightGuests={movedSet}
              search={search}
              onGuestClick={openGuest}
            />
          )}
          {manualMode && manualTarget && (
            <Card className="p-4 mt-3 text-sm">
              <div className="font-medium">
                Moving {guestName[manualTarget]} — choose the destination table:
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {tables.map((t) => (
                  <button key={t.tableId}
                    className="btn-ghost text-xs"
                    disabled={busy}
                    onClick={() => moveGuestTo(t.tableId)}>
                    {t.name}
                  </button>
                ))}
              </div>
              <div className="text-xs text-warmgrey mt-2">
                The backend re-validates every hard constraint before accepting
                the edit — invalid moves are rejected with the exact reason.
              </div>
            </Card>
          )}
        </div>

        {/* right rail */}
        <div className="space-y-4">
          {sel?.guest ? (
            <Card className="p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg">{sel.guest.name}</h3>
                <button className="text-xs text-warmgrey hover:text-charcoal"
                  onClick={() => setSelectedGuest(null)}>close</button>
              </div>
              <div className="text-sm text-warmgrey mt-1">
                {sel.table ? `Seated at ${sel.table.name} · ${sel.table.zone} zone` : "Unseated"}
                {sel.guest.wheelchair && " · wheelchair"}
                {sel.guest.ageGroup === "elderly" && " · elderly"}
              </div>
              <div className="mt-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-warmgrey mb-2 flex items-center gap-1.5">
                  <Info size={12} /> Why this seat?
                </div>
                <ul className="space-y-1.5 text-sm">
                  {(plan.explanations?.[sel.guest.guestId] || []).map((r, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-gold">•</span> {r}
                    </li>
                  ))}
                  {!plan.explanations?.[sel.guest.guestId]?.length && (
                    <li className="text-warmgrey">No explanation recorded.</li>
                  )}
                </ul>
              </div>
              {manualMode && !manualTarget && (
                <div className="text-xs text-warmgrey mt-3">
                  Select this guest to move them (validation runs on save).
                </div>
              )}
            </Card>
          ) : selectedTable ? (
            <TableInfoCard
              tableId={selectedTable}
              tables={tables}
              plan={plan}
              guests={guests}
              movedGuests={movedGuests}
              onGuestClick={openGuest}
              onClose={() => setSelectedTable(null)}
            />
          ) : (
            <Card className="p-5 text-sm text-warmgrey">
              <b className="text-charcoal">Click any guest</b> in the 3D hall to see
              why they were seated there — household fit, winter comfort,
              accessibility, VIP seating or plan stability.
              <div className="mt-2">
                <b className="text-charcoal">Click any table</b> for table information:
                who sits there, free seats, warm or cold, and wheelchair access.
              </div>
            </Card>
          )}

          <Card className="p-5">
            <h3 className="font-display text-lg mb-2">Score breakdown</h3>
            <div className="text-xs text-warmgrey mb-3">
              Soft cost — lower is better. Hard violations: none
              {plan.status !== "draft" ? " (approved)" : ""}.
            </div>
            <div className="space-y-1.5 text-sm">
              {breakdown.map(([k, v]) => (
                <div key={k} className="flex items-center gap-2">
                  <span className="w-24 text-warmgrey capitalize">{k}</span>
                  <div className="flex-1 h-2 bg-sand rounded-full overflow-hidden">
                    <div className="h-full bg-gold/70 rounded-full"
                      style={{
                        width: `${Math.min(100, (Number(v) / Math.max(1, plan.score?.total || 1)) * 100)}%`,
                      }} />
                  </div>
                  <span className="font-mono text-xs w-14 text-right">{v}</span>
                </div>
              ))}
            </div>
            {plan.warnings?.length > 0 && (
              <div className="mt-3 text-xs text-ember">
                {plan.warnings[0]}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-display text-lg">Manual editor</h3>
              <button
                className={`text-sm inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition-colors ${
                  manualMode ? "bg-gold text-white" : "bg-sand text-charcoal"
                }`}
                onClick={() => {
                  setManualMode((m) => !m);
                  setManualTarget(null);
                }}>
                <ArrowRightLeft size={14} />
                {manualMode ? "On" : "Off"}
              </button>
            </div>
            <p className="text-xs text-warmgrey">
              {manualMode
                ? "Drag a guest onto a table on the floor map, or click a guest and pick a new table. Invalid moves (capacity, separation, accessibility, locks) are rejected server-side with the reason."
                : "Turn on to move guests between tables by hand. Every edit is validated against all hard constraints and saved as a new draft version."}
            </p>
            <div className="mt-3 flex items-center gap-2 text-xs text-warmgrey">
              <Save size={13} /> Plan versions:{" "}
              <Link href="/optimizer" className="underline">
                history in the optimizer
              </Link>
            </div>
          </Card>
        </div>
      </div>
      {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
    </div>
  );
}
