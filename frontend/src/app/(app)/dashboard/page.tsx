"use client";
/** Dashboard — wedding overview, RSVP stats, seating status, live feed. */
import Invitations from "@/components/Invitations";
import PlanEvidence from "@/components/PlanEvidence";
import dynamic from "next/dynamic";
const Venue3D = dynamic(() => import("@/components/Venue3D"), {ssr:false});
import FloorCanvas from "@/components/FloorCanvas";
import Link from "next/link";
import { useState } from "react";
import { Plus, Share2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp, storedWeddingId } from "@/lib/store";
import type { ActivityEvent, Analytics, Wedding, VenueTable, SeatingPlan } from "@/lib/types";
import { Card, EmptyState, ErrorNote, Modal, SectionTitle, Spinner, Stat, Toast } from "@/components/ui";
import { fmtAgo } from "@/lib/format";

interface WeddingDetail {
  wedding: Wedding;
  stats: {
    total: number; confirmed: number; pending: number; declined: number;
    wheelchair: number; children: number; elderly: number;
    tables: number; seats: number;
  };
  yourRole: string;
  latestPlan: { version: number; status: string } | null;
  approvedPlanVersion: number | null;
}

export default function DashboardPage() {
  const { wedding, setWedding } = useApp();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ m: string; k: "ok" | "err" } | null>(null);
  const [share, setShare] = useState(false);
  const wid = wedding?.weddingId;

  const { data: list, refresh: refreshList, error: listError } = useApi<{ weddings: Wedding[] }>(
    async () => api.get("/api/v1/weddings"), []);

  const { data: detail, refresh, error } = useApi<WeddingDetail>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}`) : null), [wid], {pollMs: 8000});

  const { data: analytics } = useApi<Analytics>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/analytics`) : null),
    [wid], {pollMs: 8000});
  const version = detail?.latestPlan?.version;
  const { data: room } = useApi<{tables: VenueTable[]}>(
    async () => wid ? api.get(`/api/v1/weddings/${wid}/tables`) : null, [wid, detail?.stats.tables]);
  const { data: households } = useApi<{households: import("@/lib/types").Household[]}>(async () => wid ? api.get(`/api/v1/weddings/${wid}/households`) : null, [wid], {pollMs: 12000});
  const { data: plan } = useApi<SeatingPlan>(
    async () => wid && version ? api.get(`/api/v1/weddings/${wid}/plans/${version}`) : null, [wid, version]);
  const [selected, setSelected] = useState<string | null>(null);
  const [fallback,setFallback] = useState(false);
  const {data: directory} = useApi<{guests: import("@/lib/types").Guest[]}>(
    async () => wid ? api.guestDirectory(wid) : null, [wid,version], {pollMs: 15000});
  const [guestFocus,setGuestFocus] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const members = households?.households.flatMap(h=>h.members) ?? [];
  const seats = new Map<string, typeof members>();
  for (const member of members) {
    const id = plan?.assignments[member.guestId];
    if (!id) continue;
    if (!seats.has(id)) seats.set(id, []);
    seats.get(id)!.push(member);
  }
  function inspect(id:string|null, guest=""){
    setGuestFocus(guest);
    setSelected(id);
    setQuery("");
    setFilter("All");
  }
  const needle = query.trim().toLowerCase();
  const visible = (room?.tables ?? []).filter(table => {
    const group = seats.get(table.tableId) ?? [];
    if (filter === "Warm" && table.zone !== "warm") return false;
    if (filter === "Accessible" && !table.wheelchairAccessible) return false;
    if (filter === "Open seats" && group.length >= table.capacity) return false;
    return table.name.toLowerCase().includes(needle) ||
      group.some(guest => guest.name.toLowerCase().includes(needle));
  });
  const picked = visible.find(t => t.tableId === selected) ?? (visible.length === 1 ? visible[0] : undefined);

  async function createWedding(demo = false, scene = "classic") {
    if (!demo && !name.trim()) return;
    setBusy(true);
    try {
      const w = await api.post<Wedding>("/api/v1/weddings", {
        name: demo ? (scene === "gulmarg" ? "Zoya & Kabir · Gulmarg" : "Kashmir Winter Shaadi") : name.trim(),
        eventDate: demo ? "2026-12-28" : date,
        venueName: demo ? (scene === "gulmarg" ? "Chinar Palace, Gulmarg" : "Snowfall Hall, Srinagar") : "",
      });
      setShowCreate(false);
      refreshList();
      inspect(null);
      if (demo) {
        await api.post(`/api/v1/weddings/${w.weddingId}/demo-data`, {confirm:true,size:400,scene});
        await api.post(`/api/v1/weddings/${w.weddingId}/optimization/jobs`, {timeLimitSec:8});
        setWedding(w);
        window.location.assign("/dashboard");
        return;
      }
      setWedding(w);
      setName("");
      setDate("");
      setToast({ m: `Wedding "${w.name}" created`, k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  async function seedDemo(size: number) {
    if (!wid) return;
    setBusy(true);
    try {
      const res = await api.post<{ guests: number; tables: number }>(
        `/api/v1/weddings/${wid}/demo-data`, { confirm: true, size });
      setToast({
        m: `Demo loaded: ${size} confirmed guests, ${res.tables} tables`,
        k: "ok",
      });
      refresh();
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  if (listError) return <ErrorNote message={listError} onRetry={refreshList}/>;
  if (!list) return <Spinner label="Loading your weddings…" />;

  const demos = <section id="demos" className="demo-venues" aria-label="Create a separate demo wedding">
    {(["classic","gulmarg"] as const).map(scene=>
      <button key={scene} className={scene} disabled={busy} onClick={()=>createWedding(true,scene)}>
        <small>400 guests · {scene==="classic"?"13":"3"} warm tables</small>
        <strong>{scene==="classic"?"Srinagar glasshouse":"Gulmarg palace"}</strong>
        <span>{busy?"Preparing wedding…":"Create & solve →"}</span>
      </button>)}
  </section>;
  const createForm = <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New wedding">
          <form className="space-y-4" onSubmit={e=>{e.preventDefault(); if (!busy) void createWedding();}}>
            <p className="text-sm">Start with an empty guest list. Your other weddings stay separate.</p>
            <div>
              <label htmlFor="w-name" className="label">Wedding name</label>
              <input className="input" id="w-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Aditi & Arjun" autoFocus />
            </div>
            <div>
              <label htmlFor="w-date" className="label">Event date</label>
              <input className="input" id="w-date" type="date" value={date}
                onChange={(e) => setDate(e.target.value)} />
            </div>
            <button className="btn-primary w-full justify-center" disabled={busy || !name.trim()}
              type="submit">
              {busy ? "Creating…" : "Save wedding"}
            </button>
          </form>
        </Modal>;
  if (!wedding && list.weddings.length === 0) {
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <h1 className="text-3xl font-display">Choose a winter wedding</h1>
              <button className="btn-ghost" disabled={busy} onClick={() => setShowCreate(true)}>
                <Plus size={16} /> New wedding
              </button>
        </div>
        {demos}
        {createForm}
        {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
      </>
    );
  }

  const s = detail?.stats;
  const seating = analytics?.seating;
  return (
    <div>
      {createForm}
      {share && wedding && <Invitations key={"invites-"+wid} wedding={wedding} close={()=>setShare(false)}/>}
      <header className={"event-cover mb-4 "+(wedding?.venueName?.includes("Gulmarg") ? "gulmarg" : "")}>
        <p className="uppercase tracking-widest text-xs mb-3">{detail?.wedding.venueName} {detail?.wedding.eventDate || "Wedding workspace"}</p>
        <h1>{wedding?.name}</h1>
        <div className="flex gap-3 mt-6 flex-wrap">
          <a className="btn-primary" href={version ? `/plans/${version}` : "/optimizer"}>{version ? "Review seating plan" : "Generate seating plan"}</a>
          <Link className="btn-ghost !bg-white" href="/live">Manage arrivals</Link>
          <button className="btn-ghost !bg-white" onClick={()=>setShowCreate(true)}><Plus size={15}/> Create wedding</button>
          <button className="btn-ghost !bg-white" onClick={()=>setShare(true)}><Share2 size={15}/> Share RSVP link</button>
        </div>
      </header>
      <details className="mb-4" open={typeof window!=="undefined" && window.location.hash==="#demos"}>
        <summary className="cursor-pointer text-sm font-medium">Create a separate winter demo</summary>
        {demos}
      </details>
      {error && <ErrorNote message={error} onRetry={refresh}/>}
      {s && s.total === 0 && <Card className="p-5 mb-4"><h2 className="font-display text-xl">Set up your wedding</h2><div className="flex gap-2 flex-wrap mt-3"><Link href="/guests" className="btn-primary">Add or import guests</Link><Link className="btn-ghost" href="/venue">Add tables</Link></div><p className="mt-4 text-xs">Or start with sample guests and tables</p><div className="flex flex-wrap gap-3 mt-3">{[400,600,1000].map(size => <button key={size} disabled={busy} className="btn-ghost" onClick={() => seedDemo(size)}>{size} guests</button>)}</div></Card>}
      <div className="studio-metrics mb-4">
        <Link href="/guests"><strong>{s?.confirmed ?? "..."}</strong><small>Confirmed guests</small></Link>
        <Link href="/optimizer"><strong>{seating?.seated ?? "..."}</strong><small>Seats assigned</small></Link>
        <Link href="/analytics"><strong>{analytics?.comfort.elderlyAtWarm ?? "..."}</strong><small>Elders at warm tables</small></Link>
        <Link href="/analytics"><strong>{analytics?.comfort.wheelchairSeatedAccessible ?? "..."}</strong><small>Accessible placements</small></Link>
      </div>
      <section className="grid xl:grid-cols-[minmax(0,1fr)_295px] gap-4">
        <Card className="p-3 min-w-0 !backdrop-blur-none">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-xl">Reception hall</h2>
            <Link className="btn-ghost text-sm" href="/venue">Edit layout</Link>
          </div>
          {room?.tables.length ? fallback ?
            <FloorCanvas tables={room.tables} plan={plan ?? undefined} onSelect={inspect}
              guestNames={Object.fromEntries(members.map(g=>[g.guestId,g.name]))}
              onGuestClick={id=>inspect(plan?.assignments[id] ?? "",id)} search={query}/>
            : <Venue3D tables={room.tables} plan={plan} guests={directory?.guests}
                selectedTable={picked?.tableId} selectedGuest={guestFocus || null}
                onGuestClick={id=>inspect(plan?.assignments[id] ?? "",id)}
                onTableClick={inspect} search={query} onError={()=>setFallback(true)}
                className="h-[min(68vh,720px)] min-h-[460px]"/>
            : <p>Add tables in the seating studio.</p>}
        </Card>
        <Card className="p-4 min-w-0">
          <h2 className="font-display text-xl mb-3">Find a seat</h2>
          <input className="input text-sm" type="search" aria-label="Guest or table" placeholder="Guest or table name" value={query} onChange={e=>{setQuery(e.target.value);setSelected(null);}}/>
          <div className="flex flex-wrap gap-1 my-3">{["All","Warm","Accessible","Open seats"].map(label=>
            <button key={label} aria-pressed={filter===label} className={`rounded-lg px-2 py-1 text-xs ${filter===label?"bg-forest text-white":"bg-sand"}`} onClick={()=>{setFilter(label);setSelected(null);}}>{label}</button>)}</div>
          <div aria-live="polite" className="text-sm">
            {picked ? <>
              <button className="underline text-xs mb-3" onClick={()=>{setSelected(null);setQuery("");setFilter("All");}}>All tables</button>
              <h3 className="font-display text-2xl">{picked.name}</h3>
              <p>{seats.get(picked.tableId)?.length ?? 0} of {picked.capacity} filled · {Math.max(0,picked.capacity-(seats.get(picked.tableId)?.length ?? 0))} open</p>
              <p className="text-sm">{picked.shape==="round"?"Round":"Rectangular"} · {picked.zone} zone{picked.locked?" · Locked":""}</p>
              {picked.zone==="draught" && seats.get(picked.tableId)?.some(g=>g.ageGroup==="elderly") && <p role="alert" className="text-amber-900">Elder in a draught. Check warm tables before approval.</p>}
              {picked.wheelchairAccessible && <p className="text-forest">Wheelchair accessible</p>}
              <div className="mt-3 max-h-60 overflow-auto">{seats.get(picked.tableId)?.map(g=>
                <details open={guestFocus===g.guestId} className="py-2 border-t" key={g.guestId}><summary className="cursor-pointer">{g.name}</summary>
                <p className="text-xs mt-1">{households?.households.find(h=>h.members.some(m=>m.guestId===g.guestId))?.name} · {g.ageGroup}{g.wheelchair?" · Wheelchair access":""}</p>
                <p className="text-xs mt-1">{plan?.explanations?.[g.guestId]?.join(" ") || "Assigned by planner"}</p></details>) ?? "No guests assigned"}</div>
            </> : <>
              <p className="text-xs text-warmgrey mb-2">{visible.length} tables</p>
              <div className="max-h-72 overflow-auto">{visible.map(t=>
                <button key={t.tableId} onClick={()=>setSelected(t.tableId)} className="flex w-full justify-between border-t py-3 text-left hover:bg-sand">
                  <span>{t.name}<small className="block text-warmgrey">{t.zone}{t.wheelchairAccessible && " & accessible"}</small></span>
                  <span>{seats.get(t.tableId)?.length ?? 0}/{t.capacity}</span>
                </button>)}</div>
            </>}
          </div>
        </Card>
      </section>
      {seating && seating.unseated > 0 && <Link className="btn-primary mt-4" href="/optimizer">Find seats for {seating.unseated} guests</Link>}
      {wid && plan && room && <PlanEvidence key={wid} wid={wid} plan={plan} tables={room.tables}/>}
      {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
    </div>
  );
}
