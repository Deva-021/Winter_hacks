import Link from "next/link";
import Procession from "@/components/Procession";
import { ArrowUpRight, Armchair, Snowflake, Accessibility, Users, UserPlus, Flame, Box } from "lucide-react";

const highlights = [
  [Flame, "Winter comfort", "Prioritise warm tables for grandparents."],
  [Accessibility, "Wheelchair access", "Match guests to accessible tables."],
  [Users, "Separate tables", "Keep the two uncles apart."],
  [UserPlus, "Late RSVPs", "Fit the family in with as few moves as possible."],
] as const;

export default function Home() {
  return <Procession><main className="reception">
    <div className="winter-lights" aria-hidden="true"/>
    <header><span><Armchair size={22}/>WarmSeatAI</span><Link href="/dashboard">Planner <ArrowUpRight size={16}/></Link></header>
    <section>
      <p className="reception-location"><Snowflake size={16}/> Winter wedding · 400 guests</p>
      <h1>Shaadi<br/><em>Seating Solver</em></h1>
      <p className="reception-intro">Find a place for everyone. Explore each table in 3D and adjust the plan as replies come in.</p>
      <div className="flex gap-3 flex-wrap">
        <Link href="/dashboard" className="reception-open">Open seating planner <ArrowUpRight size={19}/></Link>
        <Link href="/dashboard#demos" className="reception-open hall-link"><Box size={18}/> Winter demos</Link>
        <Link href="/solution" className="reception-open hall-link">Solution map <ArrowUpRight size={17}/></Link>
      </div>
    </section>
    <div className="winter-rules">{highlights.map(([Icon,title,copy])=><div key={title}>
      <Icon size={20}/><strong>{title}</strong><p>{copy}</p>
    </div>)}</div>
  </main></Procession>;
}
