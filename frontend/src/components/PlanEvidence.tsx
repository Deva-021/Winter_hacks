"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import type { Constraint, Household, SeatingPlan, VenueTable } from "@/lib/types";

export default function PlanEvidence({wid,plan,tables}: {wid:string;plan:SeatingPlan;tables:VenueTable[]}) {
  const {data,error} = useApi(async () => {
    const base = `/api/v1/weddings/${wid}`;
    const [rules,people] = await Promise.all([api.get<{constraints:Constraint[]}>(base+"/constraints"),api.get<{households:Household[]}>(base+"/households")]);
    return {rules:rules.constraints.filter(c=>c.enabled && c.type==="separate"), households:people.households};
  },[wid,plan.version]);
  if(error) return <p role="alert">{error}</p>;
  if(!data) return <p aria-live="polite">Loading seating checks…</p>;
  const members = new Map(data.households.flatMap(h=>h.members.map(m=>[m.guestId,m] as const)));
  const byId = new Map(tables.map(t=>[t.tableId,t]));
  const pendingFamilies = data.households.filter(h=>h.members.some(m=>m.rsvpStatus==="pending"));

  return <div className="grid md:grid-cols-2 gap-4 mt-4">
    <section className="card p-5"><h2 className="font-display text-2xl mb-3">Family seating checks</h2>
      {data.rules.length===0 && <Link href="/constraints" className="underline">Add a separation rule</Link>}
      {data.rules.map(rule=>{
        const ids=rule.guests.map(g=>plan.assignments[g]);
        const seated=ids.every(id=>byId.has(id));
        const apart=seated && new Set(ids).size===ids.length;
        return <details key={rule.constraintId} className="border-t py-2 text-sm"><summary className="cursor-pointer">{rule.guests.map(g=>members.get(g)?.name || g).join(" & ")} · {apart?"Apart":seated?"Conflict":"Incomplete"}</summary>
          {rule.guests.map(g=><p className="mt-1 text-warmgrey" key={g}>{members.get(g)?.name || g} · {byId.get(plan.assignments[g])?.name || "Awaiting seat"}</p>)}
        </details>;
      })}
    </section>
    <section className="card p-5"><h2 className="font-display text-2xl mb-2">Last-minute RSVP</h2>
      <p className="text-sm mb-3">{pendingFamilies.length} families have guests awaiting a reply.</p>
      <Link href="/live" className="btn-ghost mr-2">Manage RSVPs</Link>
      <Link href="/optimizer" className="btn-primary">Replan →</Link>
      {plan.comparison?.previousVersion && <p className="text-sm mt-3">Since v{plan.comparison.previousVersion} · {plan.comparison.kept} kept their table · {plan.comparison.moved} changed tables.</p>}
    </section>
  </div>;
}
