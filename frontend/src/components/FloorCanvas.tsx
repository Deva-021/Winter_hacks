"use client";
/**
 * FloorCanvas — the interactive venue surface (viewer + editor).
 *
 *  • Working zoom (buttons + mouse wheel) and pan (drag the floor)
 *  • Tables drawn with chairs, occupancy rings, search spotlight and guest
 *    chips — click a chip to see why that guest sits there
 *  • Winter thermal layer: warm-zone wash, pulsing heaters, animated
 *    draught streamlines from the entrance, and a thermometer legend
 *  • Pure SVG, no chart or canvas dependency.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Flame, Maximize2, MousePointer2, Search, Snowflake, ZoomIn, ZoomOut,
} from "lucide-react";
import type { SeatingPlan, VenueTable } from "@/lib/types";

export interface FloorCanvasProps {
  tables: VenueTable[];
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  onMove?: (id: string, x: number, y: number) => void;
  plan?: SeatingPlan | null;
  guestNames?: Record<string, string>;
  onGuestDrop?: (guest:string,table:string)=>void;
  onGuestClick?: (guestId: string) => void;
  highlightGuests?: Set<string>;
  search?: string;
  height?: number;
}

interface LayerState {
  zones: boolean; heat: boolean; occupancy: boolean; guests: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function shortLabel(name: string): string {
  return name
    .replace(" (Accessible)", "")
    .replace("Head Table", "Head");
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function FloorCanvas({
  tables, selected, onSelect, onMove, plan, guestNames,
  onGuestDrop, onGuestClick, highlightGuests, search, height = 580,
}: FloorCanvasProps) {
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [layers, setLayers] = useState<LayerState>({
    zones: true, heat: true, occupancy: true, guests: true,
  });
  const [dragging,setDragging] = useState<string|null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const panRef = useRef<{
    cx: number; cy: number; vx: number; vy: number; scale: number;
  } | null>(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const wrapRef = useRef<HTMLDivElement>(null);

  const CANVAS_W = Math.max(2400, ...tables.map((t) => t.x + 260));
  const CANVAS_H = Math.max(1600, ...tables.map((t) => t.y + 260));
  const vbW = CANVAS_W / view.z;
  const vbH = CANVAS_H / view.z;

  const seatsByTable: Record<string, string[]> = {};
  if (plan) {
    for (const [gid, tid] of Object.entries(plan.assignments)) {
      (seatsByTable[tid] ||= []).push(gid);
    }
  }
  const searchNeedle = (search || "").trim().toLowerCase();

  /* ----------------------------- coordinates ----------------------------- */
  const geometry = useCallback((v: { z: number; x: number; y: number }) => {
    const svg = wrapRef.current?.querySelector("svg");
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const w = CANVAS_W / v.z, h = CANVAS_H / v.z;
    const scale = Math.min(rect.width / w, rect.height / h);
    return {
      scale,
      offX: rect.left + (rect.width - w * scale) / 2,
      offY: rect.top + (rect.height - h * scale) / 2,
      w, h,
    };
  }, [CANVAS_W, CANVAS_H]);

  const clientToWorld = useCallback((clientX: number, clientY: number) => {
    const v = viewRef.current;
    const g = geometry(v);
    if (!g) return { x: 0, y: 0 };
    return {
      x: v.x + (clientX - g.offX) / g.scale,
      y: v.y + (clientY - g.offY) / g.scale,
    };
  }, [geometry]);

  /* ------------------------------ zoom / pan ----------------------------- */
  const zoomBy = useCallback((factor: number) => {
    setView((v) => {
      const nz = clamp(v.z * factor, 1, 3);
      if (nz === v.z) return v;
      const cx = v.x + CANVAS_W / (2 * v.z);
      const cy = v.y + CANVAS_H / (2 * v.z);
      const nw = CANVAS_W / nz, nh = CANVAS_H / nz;
      return {
        z: nz,
        x: clamp(cx - nw / 2, 0, CANVAS_W - nw),
        y: clamp(cy - nh / 2, 0, CANVAS_H - nh),
      };
    });
  }, [CANVAS_W, CANVAS_H]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      const g = geometry(v);
      if (!g) return;
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      const nz = clamp(v.z * factor, 1, 3);
      if (nz === v.z) return;
      const fx = (e.clientX - g.offX) / (g.w * g.scale);
      const fy = (e.clientY - g.offY) / (g.h * g.scale);
      const wx = v.x + fx * g.w;
      const wy = v.y + fy * g.h;
      const nw = CANVAS_W / nz, nh = CANVAS_H / nz;
      setView({
        z: nz,
        x: clamp(wx - clamp(fx, 0, 1) * nw, 0, CANVAS_W - nw),
        y: clamp(wy - clamp(fy, 0, 1) * nh, 0, CANVAS_H - nh),
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [CANVAS_W, CANVAS_H, geometry]);

  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (panRef.current) {
        const p = panRef.current;
        const w = CANVAS_W / viewRef.current.z;
        const h = CANVAS_H / viewRef.current.z;
        setView((v) => ({
          ...v,
          x: clamp(p.vx - (e.clientX - p.cx) / p.scale, 0, CANVAS_W - w),
          y: clamp(p.vy - (e.clientY - p.cy) / p.scale, 0, CANVAS_H - h),
        }));
      }
    };
    const up = () => {
      setDragging(null);
      panRef.current = null;
      dragRef.current = null;
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, [CANVAS_W, CANVAS_H]);

  function startDrag(e: React.MouseEvent, t: VenueTable) {
    e.stopPropagation();
    onSelect?.(t.tableId);
    if (!onMove) return;
    const p = clientToWorld(e.clientX, e.clientY);
    dragRef.current = { id: t.tableId, dx: p.x - t.x, dy: p.y - t.y };
  }

  function onCanvasMouseMove(e: React.MouseEvent) {
    const p = clientToWorld(e.clientX, e.clientY);
    setCursor(p);
    if (dragRef.current && onMove) {
      const { id, dx, dy } = dragRef.current;
      onMove(
        id,
        clamp(Math.round(p.x - dx), 80, CANVAS_W - 80),
        clamp(Math.round(p.y - dy), 80, CANVAS_H - 80),
      );
    }
  }

  function startPan(e: React.MouseEvent) {
    const target = e.target as Element;
    if (target.tagName !== "svg" && !target.classList.contains("bg-rect")) return;
    onSelect?.(null);
    const g = geometry(viewRef.current);
    if (!g) return;
    panRef.current = {
      cx: e.clientX, cy: e.clientY,
      vx: view.x, vy: view.y,
      scale: g.scale,
    };
  }

  function fit() {
    setView({ z: 1, x: 0, y: 0 });
  }

  /* --------------------------- thermal geometry -------------------------- */
  const heaters = (() => {
    const out: number[] = [];
    for (let y = 210; y < CANVAS_H - 80; y += 220) out.push(y);
    return out;
  })();
  const warmX = 1850;
  const wallHeating = tables.some(t => t.zone === "warm" && !t.wheelchairAccessible && t.x > warmX);
  const draughtW = 520;

  return (
    <div
      className="relative rounded-2xl border border-champagne/60 bg-[#FBF7EE] overflow-hidden shadow-card"
      style={{ height }}
    >
      {/* ------------------------------ toolbars --------------------------- */}
      <div className="absolute top-3 right-3 z-10 flex gap-1.5">
        <button className="btn-ghost !px-2 !py-1.5 bg-white/95"
          title="Zoom out" disabled={view.z <= 1} onClick={() => zoomBy(1 / 1.25)}>
          <ZoomOut size={15} />
        </button>
        <button className="btn-ghost !px-2 !py-1.5 bg-white/95"
          title="Zoom in" onClick={() => zoomBy(1.25)}>
          <ZoomIn size={15} />
        </button>
        <button className="btn-ghost !px-2 !py-1.5 bg-white/95"
          title="Fit whole venue" onClick={fit}>
          <Maximize2 size={15} />
        </button>
      </div>

      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5 max-w-[76%]">
        <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-warmgrey bg-white/95 rounded-xl px-2.5 py-1.5 border border-champagne/60">
          {onMove ? (
            <>
              <MousePointer2 size={12} /> drag tables · drag floor to pan ·
              <span className="font-mono">{Math.round(cursor.x)},{Math.round(cursor.y)}</span>
            </>
          ) : (
            <>
              <MousePointer2 size={12} /> drag floor to pan · scroll to zoom ·
              <span className="font-mono">{Math.round(view.z * 100)}%</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-0.5 text-[11px] bg-white/95 rounded-xl px-1.5 py-1 border border-champagne/60">
          {([
            ["zones", "Zones"], ["heat", "Thermal"],
            ["occupancy", "Fill"], ["guests", "Guests"],
          ] as const).map(([key, label]) => (
            <button key={key}
              onClick={() => setLayers((p) => ({ ...p, [key]: !p[key] }))}
              className={`px-2 py-0.5 rounded-lg transition-colors ${
                layers[key] ? "bg-forest text-ivory" : "text-warmgrey hover:bg-sand"
              }`}
              aria-pressed={layers[key]}
              title={`Toggle ${label.toLowerCase()} layer`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* thermometer legend */}
      {layers.heat && (
        <div className="absolute bottom-3 right-3 z-10 hidden md:flex items-center gap-2.5 bg-white/95 border border-champagne/60 rounded-xl px-3 py-1.5 shadow-card">
          <Snowflake size={12} className="text-[#5E7E96]" />
          <div className="flex flex-col">
            <div className="h-2 w-32 rounded-full"
              style={{ background: "linear-gradient(90deg,#7C96AB 0%,#E9E1CF 50%,#E0A85A 100%)" }} />
            <div className="flex justify-between text-[8.5px] uppercase tracking-wider text-warmgrey mt-0.5">
              <span>Draught</span><span>Neutral</span><span>Warm</span>
            </div>
          </div>
          <Flame size={12} className="text-gold-deep" />
        </div>
      )}

      {/* search status */}
      {searchNeedle && (
        <div className="absolute bottom-14 right-3 z-10 text-[11px] bg-white/95 border border-gold/40 rounded-xl px-3 py-1.5 flex items-center gap-1.5 shadow-card">
          <Search size={12} className="text-gold-deep" />
          spotlighting guests matching “{search}”
        </div>
      )}

      {/* ------------------------------- svg ------------------------------- */}
      <div
        className="w-full h-full overflow-hidden"
        ref={wrapRef}
        onMouseDown={startPan}
        onMouseMove={onCanvasMouseMove}
      >
        <svg
          viewBox={`${view.x} ${view.y} ${vbW} ${vbH}`}
          className="w-full h-full select-none"
          style={{ cursor: onMove ? "grab" : "default" }}
          role="img"
          aria-label={`Venue floor plan with ${tables.length} tables and ${plan ? Object.keys(plan.assignments).length : 0} seated guests`}
        >
          <defs>
            <pattern id="floorPlanks" width="84" height="84" patternUnits="userSpaceOnUse">
              <path d="M 84 0 L 0 0 0 84" fill="none" stroke="#E8DCC6" strokeWidth="1" opacity="0.55" />
            </pattern>
            <linearGradient id="draughtWash" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#6C8AA3" stopOpacity="0.30" />
              <stop offset="70%" stopColor="#8FA7B8" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#8FA7B8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="warmWash" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#E2A552" stopOpacity="0.06" />
              <stop offset="60%" stopColor="#E2A552" stopOpacity="0.20" />
              <stop offset="100%" stopColor="#E2A552" stopOpacity="0.26" />
            </linearGradient>
            <radialGradient id="heaterGlow">
              <stop offset="0%" stopColor="#F0A63C" stopOpacity="0.85" />
              <stop offset="45%" stopColor="#E6A64F" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#E6A64F" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="coldGlow">
              <stop offset="0%" stopColor="#6C8AA3" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#6C8AA3" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* floor */}
          <rect className="bg-rect" x="0" y="0" width={CANVAS_W} height={CANVAS_H} fill="#FBF7EE" />
          <rect className="bg-rect" x="0" y="0" width={CANVAS_W} height={CANVAS_H} fill="url(#floorPlanks)" />
          <rect className="bg-rect" x="14" y="14" width={CANVAS_W - 28} height={CANVAS_H - 28}
            rx="26" fill="none" stroke="#DCCDB0" strokeWidth="4" />
          <rect className="bg-rect" x="26" y="26" width={CANVAS_W - 52} height={CANVAS_H - 52}
            rx="20" fill="none" stroke="#EADFCB" strokeWidth="1.5" />

          {/* ------------------------------------------------ zone washes */}
          {layers.zones && (
            <g pointerEvents="none">
              <rect className="bg-rect" x="0" y="0" width={draughtW} height={CANVAS_H}
                fill="url(#draughtWash)" />
              {wallHeating && <rect className="bg-rect" x={warmX} y="0" width={CANVAS_W - warmX} height={CANVAS_H}
                fill="url(#warmWash)" />}
              {tables.filter(t => t.zone === "warm").map(t =>
                <ellipse key={t.tableId} cx={t.x} cy={t.y} rx={t.shape === "rect" ? 220 : 125} ry="125" fill="#efb35d" opacity=".26" />)}
              {/* zone boundary lines */}
              <line x1={draughtW} y1="0" x2={draughtW} y2={CANVAS_H}
                stroke="#8FA7B8" strokeWidth="2" strokeDasharray="8 12" opacity="0.5" />
              {wallHeating && <line x1={warmX} y1="0" x2={warmX} y2={CANVAS_H}
                stroke="#C9A25C" strokeWidth="2" strokeDasharray="8 12" opacity="0.65" />}
            </g>
          )}

          {/* ------------------------------------------- draught streamlines */}
          {layers.heat && (
            <g pointerEvents="none" className="bg-rect">
              <circle className="bg-rect" cx="70" cy="800" r="120" fill="url(#coldGlow)" />
              {[
                "M 64 690 C 26 560, 128 440, 70 310 S 80 130, 160 46",
                "M 128 690 C 200 560, 118 440, 178 310 S 168 140, 244 56",
                "M 438 900 C 506 820, 414 706, 474 606 S 436 420, 496 286",
                "M 430 1480 C 498 1400, 412 1300, 474 1200 S 440 1020, 500 920",
                "M 212 1510 C 156 1410, 224 1310, 166 1210",
                "M 80 1480 C 40 1380, 104 1290, 60 1190",
              ].map((d, i) => (
                <path key={i} d={d} fill="none" stroke="#6F8CA4" strokeWidth="4"
                  strokeLinecap="round" opacity="0.5" className="draught-flow bg-rect"
                  style={{ animationDelay: `${i * 0.45}s` }} />
              ))}
              <text x="176" y="168" fontSize="21" fill="#5E7E96" fontFamily="Fraunces, Georgia, serif">
                DRAUGHT CORRIDOR
              </text>
              <text x="176" y="194" fontSize="14" fill="#7B95AA" fontFamily="Inter, system-ui, sans-serif">
                cold air from the entrance
              </text>
              <text x="372" y="120" fontSize="34" fill="#6C8AA3" opacity="0.55">❄</text>
              <text x="482" y="1520" fontSize="28" fill="#6C8AA3" opacity="0.45">❄</text>
            </g>
          )}

          {/* -------------------------------------------- warm zone heaters */}
          {layers.heat && wallHeating && (
            <g pointerEvents="none" className="bg-rect">
              {heaters.map((y, i) => (
                <g key={y}>
                  <circle className="bg-rect" cx={warmX + 6} cy={y} r="46" fill="url(#heaterGlow)" />
                  <g className="heater-pulse" style={{ animationDelay: `${(i % 4) * 0.5}s` }}>
                    <circle cx={warmX + 6} cy={y} r="11" fill="#E8A23F" opacity="0.9" />
                    <circle cx={warmX + 6} cy={y} r="5" fill="#FBE3B4" />
                  </g>
                </g>
              ))}
              <text x={warmX + (CANVAS_W - warmX) / 2} y="168" textAnchor="middle"
                fontSize="21" fill="#A2712B" fontFamily="Fraunces, Georgia, serif">
                WARM ZONE
              </text>
              <text x={warmX + (CANVAS_W - warmX) / 2} y="194" textAnchor="middle"
                fontSize="14" fill="#B48A4A" fontFamily="Inter, system-ui, sans-serif">
                ♨ heaters along the wall · best for grandparents
              </text>
            </g>
          )}

          {/* -------------------------------------------------------- stage */}
          <g pointerEvents="none">
            <rect x="950" y="24" width="500" height="76" rx="16" fill="#1F3D2B" opacity="0.9" />
            <rect x="958" y="32" width="484" height="60" rx="11" fill="none"
              stroke="#C9A96A" strokeWidth="1.5" opacity="0.8" />
            <text x="1200" y="62" textAnchor="middle" fontSize="26" fill="#FBF7EE"
              fontFamily="Fraunces, Georgia, serif" letterSpacing="2">STAGE</text>
            <text x="1200" y="82" textAnchor="middle" fontSize="12" fill="#C9A96A"
              fontFamily="Inter, system-ui, sans-serif">mandap · vows · blessings</text>
            <rect x="62" y="700" width="88" height="200" rx="12" fill="#1F3D2B" opacity="0.88" />
            <text x="106" y="800" textAnchor="middle" fontSize="18" fill="#FBF7EE"
              fontFamily="Fraunces, Georgia, serif"
              transform="rotate(-90 106 800)" letterSpacing="2">ENTRANCE</text>
          </g>

          {/* ------------------------------------------------------ tables */}
          {tables.map((t) => {
            const isRound = t.shape !== "rect";
            const w = isRound ? 140 : 176;
            const h = isRound ? 140 : 92;
            const seats = seatsByTable[t.tableId] || [];
            const isSel = selected === t.tableId;
            const occupancy = Math.min(1, seats.length / Math.max(1, t.capacity));
            const occColor = occupancy >= 0.9 ? "#1F3D2B"
              : occupancy >= 0.5 ? "#3D6B4C" : "#C9A25C";
            const showGuests = layers.guests && !!plan;
            const chipRx = isRound ? w / 2 + 42 : w / 2 + 34;
            const chipRy = isRound ? h / 2 + 42 : h / 2 + 22;
            const chairCount = Math.min(t.capacity, 16);
            const chairRx = isRound ? w / 2 + 16 : w / 2 + 12;
            const chairRy = isRound ? h / 2 + 16 : h / 2 + 12;
            const label = shortLabel(t.name);
            return (
              <g key={t.tableId} data-table={t.tableId}
                onMouseUp={()=>{
                  if(dragging && plan?.assignments[dragging]!==t.tableId) onGuestDrop?.(dragging,t.tableId);
                  setDragging(null);
                }}
                transform={`translate(${t.x} ${t.y})`}
                onMouseDown={(e) => startDrag(e, t)}
                style={{ cursor: onMove ? "move" : "pointer" }}>
                {dragging && <line x1={0} y1={0} x2={cursor.x-t.x} y2={cursor.y-t.y}
                  visibility={plan?.assignments[dragging]===t.tableId?"visible":"hidden"} pointerEvents="none"
                  stroke="#985324" strokeWidth={5} strokeDasharray="9 6"/>}
                {/* chairs */}
                {Array.from({ length: chairCount }).map((_, i) => {
                  const a = (i / chairCount) * Math.PI * 2 - Math.PI / 2;
                  return (
                    <circle key={i} cx={Math.cos(a) * chairRx} cy={Math.sin(a) * chairRy}
                      r="5.4" fill="#E9DCC4" stroke="#CBB893" strokeWidth="0.9"
                      pointerEvents="none" />
                  );
                })}
                {/* soft floor shadow */}
                <ellipse cx="0" cy={isRound ? 8 : 7} rx={isRound ? w / 2 + 3 : w / 2 + 3}
                  ry={isRound ? h / 2 + 2 : h / 2 + 2} fill="#3A2F1C" opacity="0.08"
                  pointerEvents="none" />
                {/* occupancy */}
                {layers.occupancy && plan && (isRound ? (
                  (() => {
                    const r = w / 2 + 10, c = 2 * Math.PI * r;
                    return (
                      <g pointerEvents="none" transform="rotate(-90)">
                        <circle r={r} fill="none" stroke="#EFE5D3" strokeWidth="6" />
                        <circle r={r} fill="none" stroke={occColor} strokeWidth="6"
                          strokeLinecap="round" strokeDasharray={`${c * occupancy} ${c}`} />
                      </g>
                    );
                  })()
                ) : (
                  <g pointerEvents="none">
                    <rect x={-74} y={h / 2 + 9} width="148" height="6" rx="3" fill="#EFE5D3" />
                    <rect x={-74} y={h / 2 + 9} width={148 * occupancy} height="6" rx="3"
                      fill={occColor} />
                  </g>
                ))}
                {/* table top */}
                {isRound ? (
                  <>
                    <circle r={w / 2} fill={isSel ? "#F3E4C4" : "#FFFDF8"}
                      stroke={isSel ? "#B08D3E" : "#3B3527"} strokeWidth={isSel ? 3.4 : 1.8} />
                    <circle r={w / 2 - 13} fill="none" stroke="#D9C9A8" strokeWidth="1.2"
                      strokeDasharray="2 4" pointerEvents="none" />
                  </>
                ) : (
                  <>
                    <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="14"
                      fill={isSel ? "#F3E4C4" : "#FFFDF8"}
                      stroke={isSel ? "#B08D3E" : "#3B3527"} strokeWidth={isSel ? 3.4 : 1.8} />
                    <rect x={-w / 2 + 9} y={-h / 2 + 9} width={w - 18} height={h - 18} rx="10"
                      fill="none" stroke="#D9C9A8" strokeWidth="1" strokeDasharray="2 4"
                      pointerEvents="none" />
                  </>
                )}
                <text y={isRound ? -7 : -6} textAnchor="middle"
                  fontSize={isRound ? (label.length > 7 ? 22 : 26) : 20}
                  fontWeight="600" fill="#26251F" fontFamily="Inter, system-ui, sans-serif">
                  {label}
                </text>
                <text y={isRound ? 26 : 18} textAnchor="middle" fontSize={isRound ? 19 : 16}
                  fill="#7A7466" fontFamily="Inter, system-ui, sans-serif">
                  {seats.length}/{t.capacity}
                </text>
                {/* badges */}
                {t.wheelchairAccessible && (
                  <g transform={`translate(${-w / 2 + 18} ${-h / 2 + 18})`} pointerEvents="none">
                    <circle r="14" fill="#1F3D2B" />
                    <text y="5" textAnchor="middle" fontSize="15" fill="#FBF7EE">♿</text>
                  </g>
                )}
                {t.vipEligible && (
                  <g transform={`translate(${w / 2 - 18} ${-h / 2 + 18})`} pointerEvents="none">
                    <circle r="14" fill="#B08D3E" />
                    <text y="5" textAnchor="middle" fontSize="15" fill="#FFFDF8">★</text>
                  </g>
                )}
                {/* seated guest chips */}
                {showGuests && seats.map((gid, i) => {
                  const n = Math.max(seats.length, 8);
                  const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
                  const cx = Math.cos(angle) * chipRx;
                  const cy = Math.sin(angle) * chipRy;
                  const name = guestNames?.[gid] || gid;
                  const hot = highlightGuests?.has(gid);
                  const match = !!searchNeedle && name.toLowerCase().includes(searchNeedle);
                  const fill = hot ? "#B4532A" : match ? "#B08D3E" : "#3D6B4C";
                  return (
                    <g key={gid} data-guest={gid} opacity={dragging===gid ? .4:1}
                      onClick={(e) => { e.stopPropagation(); onGuestClick?.(gid); }}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        if(e.button===0 && onGuestDrop) setDragging(gid);
                      }}
                      style={{ cursor: "pointer" }}>
                      {match && (
                        <circle cx={cx} cy={cy} r="22" fill="none" stroke="#B08D3E"
                          strokeWidth="2.8" opacity="0.85" />
                      )}
                      {hot && (
                        <circle cx={cx} cy={cy} r="20" fill="none" stroke="#B4532A"
                          strokeWidth="2.4" opacity="0.5" />
                      )}
                      <circle cx={cx} cy={cy} r="16" fill={fill}
                        stroke="#FFFDF8" strokeWidth="2" />
                      <text x={cx} y={cy + 4.8} textAnchor="middle" fontSize="12.5"
                        fontWeight="600" fill="#FBF7EE" pointerEvents="none">
                        {initials(name)}
                      </text>
                      <title>{`${name} — click for the reason behind this seat`}</title>
                    </g>
                  );
                })}
                <title>{`${t.name} · ${t.zone} zone · ${seats.length}/${t.capacity} seated${t.wheelchairAccessible ? " · accessible" : ""}`}</title>
              </g>
            );
          })}
        </svg>
      </div>

      {/* KPI strip (plan mode) */}
      {plan && (() => {
        const seated = Object.keys(plan.assignments).length;
        const seats = tables.reduce((a, t) => a + t.capacity, 0);
        const used = new Set(Object.values(plan.assignments)).size;
        return (
          <div className="absolute bottom-3 left-3 z-10 hidden sm:flex items-center gap-2.5 text-[11px] bg-white/95 rounded-xl px-3 py-2 border border-champagne/60 shadow-card">
            <span>Seated <b className="text-forest">{seated}</b></span>
            <span className="text-champagne">|</span>
            <span>Tables <b className="text-charcoal">{used}/{tables.length}</b></span>
            <span className="text-champagne">|</span>
            <span>Open <b className={seats - seated > 0 ? "text-ember" : "text-forest"}>
              {Math.max(0, seats - seated)}</b></span>
          </div>
        );
      })()}

    </div>
  );
}
