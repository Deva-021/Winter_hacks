import type { Guest, SeatingPlan, VenueTable, Zone } from "./types";

export const zones = ["warm", "neutral", "draught"] as const;
export const palette = { warm: "#ff922d", neutral: "#b1b1c6", draught: "#38bdf8" };

export function attendanceChanges(assignments: SeatingPlan["assignments"], guests: Guest[]) {
  const confirmed = new Set(guests.filter(g=>g.rsvpStatus==="confirmed").map(g=>g.guestId));
  const saved = new Set(Object.keys(assignments));
  return {
    added:[...confirmed].filter(id=>!saved.has(id)).length,
    departed:[...saved].filter(id=>!confirmed.has(id)).length,
    confirmed:confirmed.size, saved:saved.size,
  };
}

export function thermalReport(tables: VenueTable[], assignments: SeatingPlan["assignments"], guests: Guest[]) {
  const elders = new Set(guests.filter(g=>g.ageGroup==="elderly").map(g=>g.guestId));
  const rows = tables.map(table=>({table, seated:0, elders:0, free:table.capacity}));
  const lookup = new Map(rows.map(row=>[row.table.tableId, row]));
  let missing = 0;
  for (const [guest, id] of Object.entries(assignments)) {
    const row = lookup.get(id);
    if (!row) { missing++; continue; }
    row.seated++;
    row.free--;
    if (elders.has(guest)) row.elders++;
  }
  const totals = zones.map(zone=>{
    const group = rows.filter(r=>r.table.zone===zone);
    return {
      zone, capacity:group.reduce((n,r)=>n+r.table.capacity,0),
      open:group.reduce((n,r)=>n+Math.max(0,r.free),0),
      elders:group.reduce((n,r)=>n+r.elders,0),
    };
  });
  return {rows, totals, missing, overfull:rows.some(r=>r.free<0)};
}

export function findOpenTables(report:ReturnType<typeof thermalReport>, party:number, accessible:boolean, zone: Zone | "all") {
  return report.rows.filter(r=>r.free>=party && (!accessible || r.table.wheelchairAccessible)
    && (zone==="all" || r.table.zone===zone)).sort((a,b)=>
      zones.indexOf(a.table.zone)-zones.indexOf(b.table.zone) ||
      Number(a.table.wheelchairAccessible)-Number(b.table.wheelchairAccessible) ||
      a.free-b.free || a.table.name.localeCompare(b.table.name, "en", {numeric:true}));
}
