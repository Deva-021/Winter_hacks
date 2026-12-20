"use client";
/**
 * Venue3D — React wrapper around the real-time Three.js wedding hall.
 *
 * Three.js is loaded with a dynamic import only when this component mounts,
 * so other pages stay light. The wrapper adds simple controls:
 *   • camera presets (Overview, Stage, Warm side, Top view, Cinematic)
 *   • graphics quality (Auto, Cinematic, Balanced, Fast)
 *   • auto-orbit and table-name label toggles
 *   • a comfort legend, hover tooltip and loading state
 * Click a guest to ask "why this seat?", or click a table for table information.
 * If WebGL is unavailable the parent is told through `onError` and can show
 * the 2D floor plan instead.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { attendanceChanges } from "@/lib/thermal";
import ThermalPanel from "./ThermalPanel";
import { Flame, Move3d, RotateCw, Snowflake, Tag } from "lucide-react";
import type { Guest, SeatingPlan, VenueTable } from "@/lib/types";
import type {
  HoverInfo, VenueQuality, VenueSceneController, VenueViewName,
} from "./venue3d/buildScene";

export interface Venue3DProps {
  tables: VenueTable[];
  plan?: SeatingPlan | null;
  guests?: Guest[];
  selectedGuest?: string | null;
  onGuestClick?: (guestId: string) => void;
  /** Currently open table (draws a gold ring); `focusTable` flies the camera to it. */
  selectedTable?: string | null;
  onTableClick?: (tableId: string) => void;
  search?: string;
  /** Venue preview mode: no plan, no guest clicks. Table clicks still work. */
  preview?: boolean;
  height?: number;
  className?: string;
  showPresets?: boolean;
  onError?: () => void;
}

const VIEWS: { id: VenueViewName; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "stage", label: "Stage" },
  { id: "warm", label: "Warm side" },
  { id: "top", label: "Top view" },
  { id: "cinematic", label: "Cinematic" },
  { id: "balcony", label: "Balcony" },
  { id: "arrival", label: "Guest arrival" },
];

const QUALITIES: { id: VenueQuality; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "cinematic", label: "Cinematic" },
  { id: "balanced", label: "Balanced" },
  { id: "fast", label: "Fast" },
];

export default function Venue3D({
  tables, plan, guests, selectedGuest, onGuestClick,
  selectedTable = null, onTableClick, search,
  preview = false, height, className = "", showPresets = true, onError,
}: Venue3DProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const tipTitleRef = useRef<HTMLDivElement>(null);
  const tipSubRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<VenueSceneController | null>(null);
  const readyOnceRef = useRef(false);

  const onGuestClickRef = useRef(onGuestClick);
  const onTableClickRef = useRef(onTableClick);
  const onErrorRef = useRef(onError);
  const selectedRef = useRef(selectedGuest ?? null);
  const selectedTableRef = useRef(selectedTable ?? null);
  const searchRef = useRef(search ?? "");
  onGuestClickRef.current = onGuestClick;
  onTableClickRef.current = onTableClick;
  onErrorRef.current = onError;
  selectedRef.current = selectedGuest ?? null;
  selectedTableRef.current = selectedTable ?? null;
  searchRef.current = search ?? "";

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [view, setView] = useState<VenueViewName>("overview");
  const [quality, setQuality] = useState<VenueQuality>("auto");
  const [autoOrbit, setAutoOrbit] = useState(()=>typeof window==="undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [expanded,setExpanded] = useState(false);
  const [destination,setDestination] = useState("");
  const [distance,setDistance] = useState<number|null>(null);
  const destinationRef=useRef("");
  destinationRef.current=destination;
  useEffect(()=>{
    if(!expanded)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setExpanded(false);};
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[expanded]);
  const [thermal,setThermal] = useState(false);
  const thermalRef = useRef(false);
  thermalRef.current = thermal;
  const [labels, setLabels] = useState(false);
  const qualityRef = useRef<VenueQuality>("auto");
  const autoOrbitRef = useRef(true);
  const labelsRef = useRef(false);
  qualityRef.current = quality;
  autoOrbitRef.current = autoOrbit;
  labelsRef.current = labels;

  // Rebuild the 3D scene only when the venue data or the plan changes.
  const dataKey = useMemo(() => JSON.stringify({
    t: tables.map((t) => [t.tableId, t.name, t.x, t.y, t.shape, t.capacity, t.zone, t.wheelchairAccessible, t.vipEligible]),
    p: [plan?.version, plan?.assignments],
    g: guests,
    pv: preview,
  }), [tables, plan, guests, preview]);

  const handleHover = useCallback((info: HoverInfo | null, clientX: number, clientY: number) => {
    const tip = tipRef.current;
    const wrap = wrapRef.current;
    if (!tip || !wrap) return;
    if (!info) {
      tip.style.display = "none";
      return;
    }
    if (tipTitleRef.current) tipTitleRef.current.textContent = info.title;
    if (tipSubRef.current) tipSubRef.current.textContent = info.sub;
    tip.style.display = "block";
    const rect = wrap.getBoundingClientRect();
    const tw = tip.offsetWidth || 200;
    const th = tip.offsetHeight || 48;
    let x = clientX - rect.left + 14;
    let y = clientY - rect.top - th - 10;
    if (x + tw > wrap.clientWidth - 8) x = clientX - rect.left - tw - 14;
    if (x < 8) x = 8;
    if (y < 8) y = clientY - rect.top + 16;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }, []);

  useEffect(() => {
    if (!tables.length) return;
    let cancelled = false;
    const mount = mountRef.current;
    if (!mount) return;
    if (!readyOnceRef.current) setStatus("loading");
    ctrlRef.current?.dispose();
    ctrlRef.current = null;

    (async () => {
      try {
        const mod = await import("./venue3d/buildScene");
        if (cancelled) return;
        const ctrl = mod.createVenueScene(mount, {
          tables,
          plan: plan ?? null,
          guests: guests ?? [],
          preview,
          onGuestClick: (gid) => onGuestClickRef.current?.(gid),
          onTableClick: (tid) => onTableClickRef.current?.(tid),
          onHover: handleHover,
        });
        ctrl.setSelected(selectedRef.current);
        if (selectedTableRef.current) ctrl.focusTable(selectedTableRef.current);
        else ctrl.setSelectedTable(null);
        ctrl.setSearch(searchRef.current);
        ctrl.setQuality(qualityRef.current);
        ctrl.setThermal(thermalRef.current);
        ctrl.setAutoRotate(autoOrbitRef.current);
        // Names help most on small halls; keep big halls clean by default.
        const wantLabels = labelsRef.current || (tables.length > 0 && tables.length <= 24);
        ctrl.setLabels(wantLabels);
        setLabels(wantLabels);
        ctrlRef.current = ctrl;
        readyOnceRef.current = true;
        if(destinationRef.current){
          setDistance(ctrl.route(destinationRef.current));
          ctrl.setView("top");
        } else if(!selectedTableRef.current) ctrl.setView(thermalRef.current?"top":"overview");
        setView(destinationRef.current || thermalRef.current ? "top":"overview");
        setStatus("ready");
      } catch {
        if (cancelled) return;
        setStatus("error");
        onErrorRef.current?.();
      }
    })();

    return () => {
      cancelled = true;
      ctrlRef.current?.dispose();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataKey]);

  useEffect(() => {
    ctrlRef.current?.setSelected(selectedGuest ?? null);
  }, [selectedGuest]);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    // A newly opened table gets its ring and a camera fly-to (deep dive).
    if (selectedTable) ctrl.focusTable(selectedTable);
    else ctrl.setSelectedTable(null);
  }, [selectedTable]);

  useEffect(() => {
    ctrlRef.current?.setSearch(search ?? "");
  }, [search]);

  useEffect(() => {
    ctrlRef.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    ctrlRef.current?.setAutoRotate(autoOrbit);
  }, [autoOrbit]);

  useEffect(() => {
    ctrlRef.current?.setLabels(labels);
  }, [labels]);

  function pickView(name: VenueViewName) {
    setView(name);
    ctrlRef.current?.setView(name);
  }

  const changes = plan && guests?.length ? attendanceChanges(plan.assignments,guests) : null;
  const hasTableClick = !!onTableClick;

  return (<>
    <div
      ref={wrapRef}
      className={`relative w-full overflow-hidden rounded-2xl border border-champagne/60 bg-[#060d0a] shadow-card select-none ${className}`}
      style={expanded ? {position:"fixed",inset:0,width:"100vw",height:"100dvh",zIndex:80,borderRadius:0} : height ? { height } : undefined}
      data-venue3d-status={status}
    >
      <div ref={mountRef} className="absolute inset-0" />

      {/* cinematic vignette */}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{ boxShadow: "inset 0 0 110px 26px rgba(0,0,0,0.55)" }}
      />

      {/* camera presets */}
      {showPresets && status === "ready" && (
        <div className="absolute top-3 left-3 z-10 flex flex-wrap gap-1 rounded-xl bg-black/50 backdrop-blur-md px-1.5 py-1.5 border border-white/10 max-w-[68%]">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => pickView(v.id)}
              aria-pressed={view === v.id}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                view === v.id ? "bg-gold text-white" : "text-ivory/75 hover:bg-white/10 hover:text-ivory"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      {status==="ready" && <div className="absolute bottom-14 right-3 z-10 flex flex-col gap-1">
        {[["Zoom in","+",.8],["Zoom out","−",1.25],["Reset camera","↺",0],["Full screen",expanded?"×":"⛶",-1]].map(([name,icon,factor])=>
          <button key={name} type="button" aria-label={factor===-1 && expanded?"Exit full screen":String(name)}
            title={String(name)} className="bg-black/70 rounded-lg w-8 h-8 text-white border border-white/25"
            onClick={()=>{
              if(factor===-1) setExpanded(!expanded);
              else if(factor===0) pickView("overview");
              else ctrlRef.current?.zoom(Number(factor));
            }}>{icon}</button>)}
      </div>}
      {/* live badge */}
      {status === "ready" && (
        <div className="absolute top-3 right-3 z-10 hidden sm:flex items-center gap-1.5 rounded-full bg-black/50 backdrop-blur-md border border-white/10 px-2.5 py-1 text-[10.5px] text-ivory/80">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          Real-time 3D
        </div>
      )}

      {/* studio controls: quality, orbit, labels */}
      {status === "ready" && (
        <div className="absolute top-12 right-3 z-10 hidden sm:flex flex-col items-end gap-1.5">
          <label className="flex items-center gap-1.5 rounded-lg bg-black/55 backdrop-blur-md border border-white/10 px-2 py-1 text-[10.5px] text-ivory/75">
            <span className="uppercase tracking-wider text-ivory/50">Graphics</span>
            <select
              aria-label="3D graphics quality"
              value={quality}
              onChange={(e) => setQuality(e.target.value as VenueQuality)}
              className="bg-transparent text-ivory text-[10.5px] font-medium outline-none [&>option]:text-charcoal"
            >
              {QUALITIES.map((q) => (
                <option key={q.id} value={q.id}>{q.label}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setAutoOrbit((v) => !v)}
              aria-pressed={autoOrbit}
              title="Slowly turn the camera around the hall"
              className={`inline-flex items-center gap-1 rounded-lg backdrop-blur-md border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                autoOrbit
                  ? "bg-gold/90 border-gold text-white"
                  : "bg-black/55 border-white/10 text-ivory/75 hover:text-ivory"
              }`}
            >
              <RotateCw size={11} /> Orbit
            </button>
            <button
              type="button"
              onClick={() => setLabels((v) => !v)}
              aria-pressed={labels}
              title="Show table names in the hall"
              className={`inline-flex items-center gap-1 rounded-lg backdrop-blur-md border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                labels
                  ? "bg-gold/90 border-gold text-white"
                  : "bg-black/55 border-white/10 text-ivory/75 hover:text-ivory"
              }`}
            >
              <Tag size={11} /> Labels
            </button>
          </div>
        </div>
      )}

      {status==="ready" && <button type="button" className="heat-toggle"
        aria-pressed={thermal} onClick={()=>{
          const next=!thermal;
          ctrlRef.current?.setThermal(next);
          setThermal(next);
          if(next) setAutoOrbit(false);
          pickView(next ? "top" : "overview");
        }}><Flame size={14}/> Thermal</button>}
      {/* thermal legend */}
      {status === "ready" && (
        <div className="absolute bottom-3 left-3 z-10 flex flex-wrap gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/55 backdrop-blur-md border border-white/10 px-2.5 py-1.5 text-ivory/85">
            <Flame size={12} className="text-amber-300" /> Warm zone
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/55 backdrop-blur-md border border-white/10 px-2.5 py-1.5 text-ivory/85">
            <Snowflake size={12} className="text-sky-300" /> Draught corridor
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-black/55 backdrop-blur-md border border-white/10 px-2.5 py-1.5 text-ivory/85">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-emerald-400/90" /> Accessible table
          </span>
        </div>
      )}

      {/* interaction hint */}
      {status === "ready" && (
        <div className="absolute bottom-3 right-3 z-10 hidden lg:flex items-center gap-1.5 rounded-lg bg-black/55 backdrop-blur-md border border-white/10 px-2.5 py-1.5 text-[11px] text-ivory/75">
          <Move3d size={12} className="text-champagne" />
          Drag to rotate · scroll to zoom
          {preview ? "" : " · click a guest"}
          {hasTableClick ? " · click a table" : ""}
        </div>
      )}

      {/* hover tooltip */}
      <div
        ref={tipRef}
        className="pointer-events-none absolute z-20 hidden rounded-xl bg-black/85 text-ivory px-3 py-2 border border-white/15 shadow-xl backdrop-blur-md max-w-[240px]"
        style={{ display: "none", left: 0, top: 0 }}
      >
        <div ref={tipTitleRef} className="text-[12.5px] font-medium leading-tight" />
        <div ref={tipSubRef} className="text-[11px] text-ivory/70 mt-0.5 leading-snug" />
      </div>

      {/* loading state */}
      {status === "loading" && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-gradient-to-b from-[#0a1510] to-[#050b09]">
          <div className="text-center">
            <div className="mx-auto w-8 h-8 rounded-full border-2 border-champagne/25 border-t-champagne animate-spin" />
            <div className="mt-3 text-sm text-ivory/80">Building the 3D hall…</div>
            <div className="mt-1 text-[11px] text-ivory/45">
              {tables.length} tables{plan ? " · seating guests" : ""}
            </div>
          </div>
        </div>
      )}

      {/* failure state (the parent switches to the 2D plan) */}
      {status === "error" && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-[#060d0a] px-6 text-center">
          <div>
            <div className="text-sm text-ivory/85">3D view is not available on this device.</div>
            <div className="mt-1 text-xs text-ivory/50">Use the 2D floor map instead.</div>
          </div>
        </div>
      )}
    </div>
    {status==="ready" && tables.some(t=>t.wheelchairAccessible) &&
      <div className="mt-2 flex items-center flex-wrap gap-2 text-xs">
        <select className="input text-xs !w-auto max-w-full" aria-label="Accessible route from entrance" value={destination}
          onChange={e=>{
            const id=e.target.value;
            setDestination(id);
            setDistance(ctrlRef.current?.route(id)??null);
            if(id){setAutoOrbit(false);pickView("top");}
          }}>
          <option value="">Accessible routes · Off</option>
          {tables.filter(t=>t.wheelchairAccessible).map(t=><option key={t.tableId} value={t.tableId}>Entrance → {t.name}</option>)}
        </select>
        {destination && <span role="status">{distance==null?"No clear route found. Review the layout.":`Approx. ${distance.toFixed(1)} m · 0.9 m path · 1.5 m turning circle`} Check clearance on site.</span>}
      </div>}
    {changes && (changes.added>0 || changes.departed>0) && (
      <div role="status" className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 flex flex-wrap gap-2 items-center justify-between text-sm text-amber-950">
        <span>Saved plan: {changes.saved} seated &middot; Now: {changes.confirmed} confirmed
          <small className="block">{changes.added} need seats &middot; {changes.departed} no longer confirmed</small>
        </span>
        <Link className="btn-primary text-xs" href="/optimizer">Replan</Link>
      </div>)}
    {thermal && status==="ready" && <ThermalPanel tables={tables} guests={guests} plan={plan}
      inspect={id=>{
        onTableClick?.(id);
        ctrlRef.current?.focusTable(id);
        wrapRef.current?.scrollIntoView({block:"nearest"});
      }}/>}
  </>);
}
