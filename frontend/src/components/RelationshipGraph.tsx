"use client";
/**
 * RelationshipGraph — interactive force-directed network of the guest
 * list. Nodes are confirmed guests (colored by household, badged for
 * wheelchair / VIP / elderly). Edges are constraints: mandatory-together
 * (thick forest), soft-together (thin forest), separate (dashed berry —
 * the feuds), guardian↔child (gold), nearby (champagne).
 *
 * Zero chart dependencies: the force simulation (repulsion + household
 * gravity + constraint springs + centering) is ~120 lines of seeded,
 * deterministic JS. Interactions: pan, zoom, drag nodes, hover tooltips,
 * click to spotlight a guest's edges, constraint-type filters, search.
 */
import { useMemo, useRef, useState } from "react";
import { Search, Users2 } from "lucide-react";
import type { Constraint, Guest, SeatingPlan, VenueTable } from "@/lib/types";

const W = 1000, H = 640;
const EDGE_STYLE: Record<string, { color: string; dash?: string; width: number; label: string }> = {
  together: { color: "#1F3D2B", width: 2.6, label: "must sit together" },
  separate: { color: "#7C2D3E", dash: "6 5", width: 2.4, label: "never together" },
  guardian: { color: "#B08D3E", width: 2.2, label: "guardian ↔ child" },
  nearby: { color: "#C9A96A", dash: "2 4", width: 1.6, label: "prefer nearby" },
};

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Node {
  id: string; name: string; hh: string; x: number; y: number;
  vx: number; vy: number; wheelchair: boolean; vip: boolean; elderly: boolean;
  fixed?: boolean;
}
interface Edge { a: number; b: number; type: string }

function simulate(nodes: Node[], edges: Edge[], iterations: number) {
  const rnd = mulberry32(42);
  nodes.forEach((n, i) => {
    const a = rnd() * Math.PI * 2;
    n.x = W / 2 + Math.cos(a) * (60 + rnd() * 240);
    n.y = H / 2 + Math.sin(a) * (50 + rnd() * 200);
  });
  const hhCentroid: Record<string, { x: number; y: number; n: number }> = {};
  for (let it = 0; it < iterations; it++) {
    // household centroids
    for (const k in hhCentroid) delete hhCentroid[k];
    nodes.forEach((n) => {
      const c = (hhCentroid[n.hh] ||= { x: 0, y: 0, n: 0 });
      c.x += n.x; c.y += n.y; c.n++;
    });
    Object.values(hhCentroid).forEach((c) => {
      c.x /= c.n; c.y /= c.n;
    });
    // repulsion (capped pairwise; grid-free is fine at n ≤ 1000 with few iters)
    const rep = 2200;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = 0.5; dy = 0.5; d2 = 0.5; }
        if (d2 > 90000) continue; // cutoff: only near neighbours push
        const f = rep / d2;
        const d = Math.sqrt(d2);
        const fx = (dx / d) * f, fy = (dy / d) * f;
        a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      }
    }
    // household gravity + constraint springs + centering
    nodes.forEach((n) => {
      const c = hhCentroid[n.hh];
      if (c) { n.vx += (c.x - n.x) * 0.045; n.vy += (c.y - n.y) * 0.045; }
      n.vx += (W / 2 - n.x) * 0.0022; n.vy += (H / 2 - n.y) * 0.003;
    });
    edges.forEach((e) => {
      const a = nodes[e.a], b = nodes[e.b];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.max(8, Math.hypot(dx, dy));
      const want = e.type === "separate" ? 190 : 55;
      const f = (d - want) * (e.type === "separate" ? 0.028 : 0.05);
      const fx = (dx / d) * f, fy = (dy / d) * f;
      a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
    });
    // integrate + damp
    nodes.forEach((n) => {
      if (n.fixed) return;
      n.vx *= 0.82; n.vy *= 0.82;
      n.x = Math.max(30, Math.min(W - 30, n.x + n.vx));
      n.y = Math.max(30, Math.min(H - 30, n.y + n.vy));
    });
  }
}

function hhHue(hh: string): number {
  let h = 0;
  for (let i = 0; i < hh.length; i++) h = (h * 31 + hh.charCodeAt(i)) % 360;
  return h;
}

export default function RelationshipGraph({
  guests, constraints, plan, tables,
}: {
  guests: Guest[]; constraints: Constraint[];
  plan?: SeatingPlan | null; tables?: VenueTable[];
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [activeTypes, setActiveTypes] = useState<Record<string, boolean>>({
    together: true, separate: true, guardian: true, nearby: true,
  });
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [, setTick] = useState(0); // re-render during node drag
  const panRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const dragRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const { nodes, edges, byId } = useMemo(() => {
    const confirmed = guests.filter((g) => g.rsvpStatus === "confirmed");
    const idx: Record<string, number> = {};
    const ns: Node[] = confirmed.map((g, i) => {
      idx[g.guestId] = i;
      return {
        id: g.guestId, name: g.name, hh: g.householdId || "—",
        x: 0, y: 0, vx: 0, vy: 0,
        wheelchair: g.wheelchair, vip: g.vip,
        elderly: g.ageGroup === "elderly",
      };
    });
    const es: Edge[] = [];
    constraints.forEach((c) => {
      if (c.type in EDGE_STYLE && c.enabled !== false) {
        for (let i = 0; i < c.guests.length; i++)
          for (let j = i + 1; j < c.guests.length; j++) {
            const a = idx[c.guests[i]], b = idx[c.guests[j]];
            if (a !== undefined && b !== undefined) es.push({ a, b, type: c.type });
          }
      }
    });
    // one-time layout (fewer iterations for very large weddings)
    simulate(ns, es, ns.length > 500 ? 26 : 60);
    return { nodes: ns, edges: es, byId: idx };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guests, constraints]);

  const spotlight = selected || (q.trim()
    ? nodes.find((n) => n.name.toLowerCase().includes(q.toLowerCase()))?.id
    : null);
  const spotlightIdx = spotlight ? byId[spotlight] : undefined;
  const litEdges = new Set<number>();
  if (spotlightIdx !== undefined)
    edges.forEach((e, i) => {
      if (e.a === spotlightIdx || e.b === spotlightIdx) litEdges.add(i);
    });
  // when spotlighting, only the guest and its direct neighbours stay lit
  const litNodes = new Set<number>(
    spotlightIdx !== undefined ? [spotlightIdx] : []);
  litEdges.forEach((i) => {
    const e = edges[i];
    litNodes.add(e.a);
    litNodes.add(e.b);
  });

  const tableOf = (gid: string) => {
    if (!plan || !tables) return undefined;
    const tid = plan.assignments[gid];
    return tables.find((t) => t.tableId === tid)?.name;
  };

  function toLocal(e: React.MouseEvent) {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H,
    };
  }

  const sel = spotlightIdx !== undefined ? nodes[spotlightIdx] : null;

  return (
    <div>
      {/* controls */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-warmgrey" />
          <input className="input !pl-8 !py-1.5 text-sm w-52"
            placeholder="Spotlight a guest…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {Object.entries(EDGE_STYLE).map(([type, st]) => (
          <button key={type} onClick={() => setActiveTypes((p) => ({
            ...p, [type]: !p[type] }))}
            className={`text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${
              activeTypes[type]
                ? "bg-white border-champagne text-charcoal"
                : "bg-sand/50 border-transparent text-warmgrey/60"}`}
            title={st.label}>
            <span className="inline-block w-4 align-middle mr-1"
              style={{ borderTop: `2.5px ${st.dash ? "dashed" : "solid"} ${st.color}` }} />
            {st.label}
          </button>
        ))}
        <span className="text-xs text-warmgrey ml-auto flex items-center gap-1.5">
          <Users2 size={13} /> {nodes.length} guests · {edges.length} constraints
        </span>
      </div>

      <div className="relative rounded-2xl border border-champagne/60 bg-white/70 overflow-hidden"
        style={{ height: 520 }}>
        <div className="absolute top-3 right-3 z-10 flex gap-1.5">
          <button className="btn-ghost !px-2 !py-1 bg-white/90"
            onClick={() => setZoom((z) => Math.max(0.5, z - 0.15))}>−</button>
          <span className="text-xs text-warmgrey self-center">{Math.round(zoom * 100)}%</span>
          <button className="btn-ghost !px-2 !py-1 bg-white/90"
            onClick={() => setZoom((z) => Math.min(2.5, z + 0.15))}>+</button>
          <button className="btn-ghost !px-2 !py-1 bg-white/90"
            onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>reset</button>
        </div>

        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-full select-none"
          onMouseDown={(e) => {
            if ((e.target as Element).tagName === "svg")
              panRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          }}
          onMouseMove={(e) => {
            if (panRef.current) {
              setPan({
                x: panRef.current.px + (e.clientX - panRef.current.x),
                y: panRef.current.py + (e.clientY - panRef.current.y),
              });
            } else if (dragRef.current !== null) {
              const p = toLocal(e);
              const n = nodes[dragRef.current];
              n.x = Math.max(24, Math.min(W - 24, p.x));
              n.y = Math.max(24, Math.min(H - 24, p.y));
              n.fixed = true;
              setTick((t) => t + 1);
            }
          }}
          onMouseUp={() => { panRef.current = null; dragRef.current = null; }}
          onMouseLeave={() => { panRef.current = null; dragRef.current = null; }}
          style={{ cursor: "grab" }}>
          <defs>
            <radialGradient id="rg-halo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#B08D3E" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#B08D3E" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom}) `}>
            {/* edges */}
            {edges.map((e, i) => {
              if (!activeTypes[e.type]) return null;
              const a = nodes[e.a], b = nodes[e.b];
              const st = EDGE_STYLE[e.type];
              const lit = litEdges.has(i);
              return (
                <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                  stroke={st.color} strokeWidth={lit ? st.width + 2.4 : st.width}
                  strokeDasharray={st.dash} opacity={lit ? 1 : spotlight ? 0.1 : 0.5} />
              );
            })}
            {/* nodes */}
            {nodes.map((n, i) => {
              const hue = hhHue(n.hh);
              const isSel = spotlight === n.id;
              const dim = spotlightIdx !== undefined && !litNodes.has(i);
              return (
                <g key={n.id} transform={`translate(${n.x} ${n.y})`}
                  onMouseDown={(e) => { e.stopPropagation(); dragRef.current = i; }}
                  onMouseEnter={() => setHover(n.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelected((s) => (s === n.id ? null : n.id));
                  }}
                  style={{ cursor: "pointer" }}>
                  {isSel && <circle r="26" fill="url(#rg-halo)" />}
                  {n.elderly && (
                    <circle r="9" fill="none" stroke="#C9A96A" strokeWidth="1.2" opacity="0.8" />
                  )}
                  {n.wheelchair && (
                    <circle r="10.5" fill="none" stroke="#1F3D2B" strokeWidth="2"
                      strokeDasharray="3 2.4" />
                  )}
                  <circle r="7" fill={`hsl(${hue} 42% 58%)`}
                    stroke={isSel ? "#B08D3E" : "#FBF8F2"}
                    strokeWidth={isSel ? 2.6 : 1.4}
                    opacity={dim ? 0.25 : 1} />
                  {n.vip && (
                    <text y="-9.5" textAnchor="middle" fontSize="9" fill="#B08D3E">★</text>
                  )}
                  {(isSel || hover === n.id) && (
                    <text y="20" textAnchor="middle" fontSize="10.5" fontWeight="600"
                      fill="#26251F" stroke="#FBF8F2" strokeWidth="3" paintOrder="stroke">
                      {n.name}
                    </text>
                  )}
                  <title>{`${n.name}${n.wheelchair ? " · wheelchair" : ""}` +
                    (n.elderly ? " · elderly" : "") + (n.vip ? " · VIP" : "")}</title>
                </g>
              );
            })}
          </g>
        </svg>

        {/* selected-guest detail card */}
        {sel && (
          <div className="absolute bottom-3 left-3 bg-white/95 border border-champagne rounded-xl p-3.5 shadow-lift max-w-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-medium text-sm">{sel.name}</div>
                <div className="text-xs text-warmgrey">
                  {tableOf(sel.id) ? `Seated at ${tableOf(sel.id)}` : "Not seated"}
                </div>
                <div className="flex gap-1.5 mt-1.5">
                  {sel.wheelchair && <span className="badge bg-forest/10 text-forest border-forest/25">wheelchair</span>}
                  {sel.elderly && <span className="badge bg-gold/10 text-gold-deep border-gold/30">elderly</span>}
                  {sel.vip && <span className="badge bg-sand text-warmgrey border-champagne">VIP</span>}
                </div>
              </div>
              <button className="text-warmgrey hover:text-charcoal text-xs"
                onClick={() => { setSelected(null); setQ(""); }}>✕</button>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-2.5 text-xs text-warmgrey">
        <span>Node colour = household</span>
        <span>◐ dashed green ring = wheelchair</span>
        <span>○ outer ring = elderly</span>
        <span>★ = VIP</span>
        <span>Drag nodes · drag background to pan</span>
      </div>
    </div>
  );
}
