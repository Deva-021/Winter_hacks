"use client";
import { useMemo, useState } from "react";
import type { Guest, SeatingPlan, VenueTable, Zone } from "@/lib/types";
import { findOpenTables, palette, thermalReport } from "@/lib/thermal";

type Props = {
  tables: VenueTable[];
  plan?: SeatingPlan | null;
  guests?: Guest[];
  inspect: (id:string)=>void;
};

export default function ThermalPanel({tables, plan, guests, inspect}:Props) {
  const [party,setParty] = useState(3);
  const [access,setAccess] = useState(false);
  const [zone,setZone] = useState<Zone | "all">("all");
  const report = useMemo(()=>thermalReport(tables,plan?.assignments ?? {},guests ?? []),[tables,plan,guests]);
  const incomplete = !guests || guests.length < Object.keys(plan?.assignments ?? {}).length;
  const options = findOpenTables(report,party,access,zone);
  const cold = report.rows.filter(r=>r.elders && r.table.zone==="draught");
  return <section className="thermal-panel" aria-label="Thermal seating details">
    <h3>Winter comfort</h3>
    <p>Assigned zones · {plan ? "Plan v"+plan.version : "Venue capacity only"} · Tap a zone to filter.</p>
    <div className="thermal-zones">
      {report.totals.map(t=><button key={t.zone} type="button" aria-pressed={zone===t.zone}
        onClick={()=>setZone(zone===t.zone ? "all" : t.zone)}>
        <b><i style={{background:palette[t.zone]}}/>{t.zone}</b>
        <strong>{t.open} open</strong>
        <span>{t.capacity} seats{plan && !incomplete ? " · "+t.elders+" elders" : ""}</span>
        <div><div style={{width:(t.capacity ? 100*(t.capacity-t.open)/t.capacity : 0)+"%",background:palette[t.zone]}}/></div>
      </button>)}
    </div>
    {!!cold.length && <div className="mb-3">Elders in draughts
      {cold.map(r=><button type="button" className="ml-2 underline" key={r.table.tableId}
        onClick={()=>inspect(r.table.tableId)}>{r.table.name} ({r.elders})</button>)}</div>}
    {report.missing || report.overfull ? <p role="alert">Layout changed. Replan before offering seats.</p> :
      <><div className="flex flex-wrap gap-3 items-center">
        <label>Late party <select aria-label="Late party size" value={party} onChange={e=>setParty(+e.target.value)}>
          {Array.from({length:12},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}
        </select></label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={access}
          onChange={e=>setAccess(e.target.checked)}/> Wheelchair access</label>
      </div>
      <div className="flex flex-wrap items-center gap-2 my-3" aria-live="polite">
        {options.length ? <select aria-label="Find a table with space" value="" onChange={e=>inspect(e.target.value)}>
          <option value="" disabled>Explore {options.length} matching {options.length===1?"table":"tables"}</option>
          {options.map(({table,free})=><option key={table.tableId} value={table.tableId}>
            {table.name} · {table.zone} · {free} open
          </option>)}
        </select> : <span>No single table fits. Try another zone or replan.</span>}
        {zone!=="all" && <button type="button" className="underline" onClick={()=>setZone("all")}>All zones</button>}
      </div>
      <p>Space check only. Confirm the RSVP and replan to check family rules.</p></>}
  </section>;
}
