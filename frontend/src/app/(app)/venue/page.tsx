"use client";
/** Venue & table management — interactive floor editor + table inspector. */
import { useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type { VenueTable, Zone, SeatingPlan, Household } from "@/lib/types";
import Venue3D from "@/components/Venue3D";
import FloorCanvas from "@/components/FloorCanvas";
import { Card, ErrorNote, SectionTitle, Spinner, Toast, EmptyState } from "@/components/ui";

import dynamic from "next/dynamic";
const VenueModel = dynamic(() => import("@/components/VenueModel"), {ssr:false});

export default function VenuePage() {
  const [mode,setMode] = useState("3D hall");
  const preview = mode !== "Floor plan";
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const { data, loading, refresh, error } = useApi<{ tables: VenueTable[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/tables`) : null), [wid]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, VenueTable[]>>({});
  const [toast, setToast] = useState<{ m: string; k: "ok" | "err" } | null>(null);
  const [busy, setBusy] = useState(false);

  const tables = draft[wid] ?? data?.tables ?? [];
  const { data: plan } = useApi<SeatingPlan>(async () => {
    if (!wid) return null;
    const detail = await api.get<{latestPlan?:{version:number}}>(`/api/v1/weddings/${wid}`);
    const version = detail.latestPlan?.version;
    return version ? api.get<SeatingPlan>(`/api/v1/weddings/${wid}/plans/${version}`) : null;
  }, [wid]);
  const { data: directory } = useApi<{guests: import("@/lib/types").Guest[]}>(async () =>
    wid ? api.guestDirectory(wid) : null, [wid]);
  const { data: groups } = useApi<{households: Household[]}>(async () =>
    wid ? api.get(`/api/v1/weddings/${wid}/households`) : null, [wid]);
  const roster = groups?.households.flatMap(h=>h.members).filter(g=>plan?.assignments[g.guestId]===selected) ?? [];
  const sel = tables.find((t) => t.tableId === selected) || null;

  function setLocal(next: VenueTable[]) {
    setDraft((d) => ({ ...d, [wid]: next }));
  }

  function moveTable(id: string, x: number, y: number) {
    setLocal(tables.map((t) => (t.tableId === id ? { ...t, x, y } : t)));
  }

  async function saveTable(t: VenueTable) {
    setBusy(true);
    try {
      const body = { ...t, expectedVersion: t.version };
      await api.patch(`/api/v1/weddings/${wid}/tables/${t.tableId}`, body);
      setDraft((d) => ({ ...d, [wid]: (d[wid] ?? tables).map((x) =>
        x.tableId === t.tableId ? { ...t, version: t.version + 1 } : x) }));
      refresh();
      setToast({ m: `${t.name} saved`, k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  async function addTable() {
    setBusy(true);
    try {
      const n = tables.length + 1;
      const t = await api.post<VenueTable>(`/api/v1/weddings/${wid}/tables`, {
        name: `Table ${n}`, shape: "round", capacity: 10,
        x: 700 + ((n * 130) % 1100), y: 450 + ((n * 90) % 900),
        zone: "neutral", wheelchairAccessible: false, vipEligible: false,
      });
      setLocal([...tables, t]);
      setSelected(t.tableId);
      setToast({ m: `${t.name} added — drag it into place`, k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  async function removeTable(t: VenueTable) {
    if (!confirm(`Remove ${t.name}? Guests assigned to it will need re-seating.`)) return;
    try {
      await api.delete(`/api/v1/weddings/${wid}/tables/${t.tableId}`);
      setLocal(tables.filter((x) => x.tableId !== t.tableId));
      setSelected(null);
      setToast({ m: `${t.name} removed`, k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    }
  }

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorNote message={error} onRetry={refresh} />;

  return (
    <div>
      <SectionTitle
        title="Venue & tables"
        subtitle={`${tables.length} tables · ${tables.reduce((a, t) => a + t.capacity, 0)} seats · choose Arrange tables to move them`}
        right={
          <button className="btn-primary text-sm" onClick={addTable} disabled={busy}>
            <Plus size={15} /> Add table
          </button>
        }
      />

      {tables.length === 0 ? (
        <EmptyState
          title="No tables yet"
          body="Add tables and arrange them on the floor plan. Mark wheelchair-accessible tables, VIP head tables, and set warm/draught zones by position."
          action={
            <button className="btn-primary" onClick={addTable}>
              <Plus size={15} /> Add your first table
            </button>
          }
        />
      ) : (
        <div className="grid lg:grid-cols-[1fr_300px] gap-4">
          <div className="min-w-0"><div className="flex flex-wrap gap-2 mb-3">{["3D hall","Arrange tables","Floor plan"].map((label)=><button key={label} aria-pressed={mode === label} className={mode === label ? "btn-primary" : "btn-ghost"} onClick={()=>setMode(label)}>{label}</button>)}</div>
          {mode === "3D hall" ?
            <Venue3D tables={tables} plan={plan} guests={directory?.guests} selectedTable={sel?.tableId}
              onTableClick={setSelected} onGuestClick={id=>setSelected(plan?.assignments[id] ?? null)}
              className="h-[min(68vh,720px)] min-h-[460px]" onError={()=>setMode("Floor plan")}/>
          : preview ? <VenueModel plan={plan} tables={tables} onSelect={setSelected} onMove={moveTable}/> : <FloorCanvas
            tables={tables}
            selected={selected}
            onSelect={setSelected}
            onMove={moveTable}
          />
          }</div>
          {/* inspector */}
          <div className="space-y-4">
            {sel ? (
              <Card className="p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display text-lg">{sel.name}</h3>
                  <button className="btn-danger text-xs"
                    onClick={() => removeTable(sel)}>
                    <Trash2 size={13} /> Remove
                  </button>
                </div>
                {plan && groups && <details className="mb-4 text-sm">
                  <summary className="cursor-pointer">{roster.length} of {sel.capacity} seated &middot; View guests</summary>
                  {roster.map(g=><p className="border-t py-1" key={g.guestId}>{g.name}</p>)}
                </details>}
                <div className="space-y-3.5 text-sm">
                  <div>
                    <label className="label">Name</label>
                    <input className="input" value={sel.name}
                      onChange={(e) => setLocal(tables.map((t) =>
                        t.tableId === sel.tableId ? { ...t, name: e.target.value } : t))} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label">Shape</label>
                      <select className="input" value={sel.shape}
                        onChange={(e) => setLocal(tables.map((t) =>
                          t.tableId === sel.tableId
                            ? { ...t, shape: e.target.value as "round" | "rect" } : t))}>
                        <option value="round">Round</option>
                        <option value="rect">Rectangular</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Capacity</label>
                      <input className="input" type="number" min={1} max={24}
                        value={sel.capacity}
                        onChange={(e) => setLocal(tables.map((t) =>
                          t.tableId === sel.tableId
                            ? { ...t, capacity: Number(e.target.value) } : t))} />
                    </div>
                  </div>
                  <div>
                    <label className="label">Thermal zone (by position)</label>
                    <select className="input" value={sel.zone}
                      onChange={(e) => setLocal(tables.map((t) =>
                        t.tableId === sel.tableId
                          ? { ...t, zone: e.target.value as Zone } : t))}>
                      <option value="neutral">Neutral</option>
                      <option value="warm">Warm (heaters)</option>
                      <option value="draught">Draught (near entrance)</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" className="accent-gold w-4 h-4"
                        checked={sel.wheelchairAccessible}
                        onChange={(e) => setLocal(tables.map((t) =>
                          t.tableId === sel.tableId
                            ? { ...t, wheelchairAccessible: e.target.checked } : t))} />
                      Wheelchair accessible (step-free route)
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" className="accent-gold w-4 h-4"
                        checked={sel.vipEligible}
                        onChange={(e) => setLocal(tables.map((t) =>
                          t.tableId === sel.tableId
                            ? { ...t, vipEligible: e.target.checked } : t))} />
                      VIP / head-table eligible
                    </label>
                  </div>
                  <button className="btn-gold w-full justify-center" disabled={busy}
                    onClick={() => saveTable(sel)}>
                    <Save size={14} /> Save table
                  </button>
                </div>
              </Card>
            ) : (
              <Card className="p-5 text-sm text-warmgrey">
                Select a table to see its guests or edit its details.
              </Card>
            )}
            {!preview && <Card className="p-5 text-xs text-warmgrey space-y-1.5">
              <div className="font-semibold text-charcoal text-sm mb-1">Legend</div>
              <div>♿ — wheelchair-accessible table</div>
              <div>★ — VIP/head-table eligible</div>
              <div>Right strip — warm zone (heaters)</div>
              <div>Left strip — draught corridor (entrance)</div>
            </Card>}
          </div>
        </div>
      )}
      {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
    </div>
  );
}
