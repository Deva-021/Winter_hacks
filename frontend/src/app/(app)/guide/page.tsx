"use client";
/**
 * Guide — the in-app user manual: the 5-step flow plus what every screen
 * and option does, in plain language (kept deliberately short).
 */
import {
  Bot, CalendarHeart, ClipboardList, Map, Radio, ScrollText, Settings,
  Sparkles, Users2, Activity,
} from "lucide-react";
import Link from "next/link";
import { Card, SectionTitle } from "@/components/ui";

const FLOW = [
  {
    n: 1, title: "Add your guests", icon: Users2, href: "/guests",
    body: "Add guests one by one, import a CSV, or load the demo wedding (400 / 600 / 1000 guests) from the Dashboard. Mark wheelchair users, elderly guests, VIPs and dietary needs — the optimizer uses all of it.",
    options: [
      ["RSVP status", "confirmed (attending), pending (no reply yet), declined"],
      ["Import CSV", "columns: name, household, rsvpStatus, ageGroup, wheelchair, vip, dietary"],
      ["Households", "families that should sit together — invite links are per household"],
    ],
  },
  {
    n: 2, title: "Map your venue", icon: Map, href: "/venue",
    body: "Draw your tables on the floor plan. Drag to move, click to edit. Zones matter: warm tables suit elderly guests, the draught corridor (near the entrance) does not.",
    options: [
      ["Zones", "warm (heaters), neutral, draught (near entrance)"],
      ["♿ Accessible", "wheelchair users can only be seated at these tables"],
      ["★ VIP table", "the optimizer places VIP guests here first"],
      ["Locked", "a frozen table the optimizer will not touch"],
    ],
  },
  {
    n: 3, title: "Set the rules", icon: ClipboardList, href: "/constraints",
    body: "Rules are the heart of the system. Hard rules (mandatory / separate / lock) are never broken — the solver refuses instead. Soft preferences improve comfort but can be traded off.",
    options: [
      ["Must sit together", "family cores, couples — never split (hard)"],
      ["Never together", "feuding guests — always different tables (hard)"],
      ["Guardian ↔ child", "children sit with their guardian (hard)"],
      ["Prefer nearby", "friends close by — soft, improves the score"],
      ["Warm zone / VIP", "comfort preferences — soft"],
    ],
  },
  {
    n: 4, title: "Generate the plan", icon: CalendarHeart, href: "/optimizer",
    body: "One click runs the full workflow: load → validate → solve → re-validate → compare → save. On AWS this is Step Functions; locally the same steps run inline. Open the plan to see every seat's reasons.",
    options: [
      ["Time limit", "longer runs = better soft score (hard rules never traded)"],
      ["Approve", "locks the plan in; late RSVPs then re-anchor to it"],
      ["Manual moves", "drag a guest to another table — validated against every hard rule"],
      ["Exports", "CSV, PDF report and JSON layout"],
    ],
  },
  {
    n: 5, title: "Run the event day", icon: Radio, href: "/live",
    body: "On the day: check guests in by name (or scan their household QR from the RSVP page), watch VIP and accessibility arrivals live, and handle cancellations — one tap re-runs the optimizer without moving already-seated guests.",
    options: [
      ["QR invitations", "each household's code opens their personal RSVP page"],
      ["Cancel a guest", "marks them not attending and flags the plan for re-optimization"],
      ["Live activity", "every arrival and change, with timestamps"],
    ],
  },
];

const PAGES = [
  ["/dashboard", "Dashboard", "Your command center: KPIs, the 4-step timeline, the latest plan and activity.", null],
  ["/agents", "Agent Center", "Live map of the 8 agents (real system modules): statuses, metrics, the approval queue, workflow traces and activity.", Bot],
  ["/analytics", "Insights", "Five tabs of charts: overview, winter comfort, RSVP timeline, solver performance, and the interactive relationship graph.", Activity],
  ["/audit", "Audit log", "Every change — who, what, when — for full traceability.", ScrollText],
  ["/settings", "Settings", "Team members and their roles (owner / planner / viewer).", Settings],
];

export default function GuidePage() {
  return (
    <div>
      <SectionTitle
        title="Guide — every option, explained simply"
        subtitle="The whole product in five steps; click a step to jump straight in"
      />

      <div className="space-y-4">
        {FLOW.map((f) => (
          <Card key={f.n} className="p-6">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-2xl bg-forest text-ivory grid place-items-center font-display text-lg shrink-0">
                {f.n}
              </div>
              <div className="flex-1 min-w-0">
                <Link href={f.href}
                  className="font-display text-xl hover:text-forest transition-colors inline-flex items-center gap-2">
                  {f.title} <span className="text-xs text-gold-deep font-sans">open →</span>
                </Link>
                <p className="text-sm text-charcoal/80 mt-1.5 max-w-3xl">
                  {f.body}
                </p>
                <div className="grid sm:grid-cols-2 gap-1.5 mt-3">
                  {f.options.map(([opt, what]) => (
                    <div key={opt}
                      className="text-xs rounded-lg bg-sand/60 px-3 py-2">
                      <b className="text-charcoal">{opt}</b>
                      <span className="text-warmgrey"> — {what}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <h2 className="font-display text-2xl mt-8 mb-3">The other screens</h2>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {PAGES.map(([href, label, desc, Icon]) => (
          <Link key={href as string} href={href as string}>
            <Card className="p-5 h-full hover:bg-sand/50 transition-colors">
              <div className="flex items-center gap-2 text-forest">
                {Icon ? <Icon size={17} /> : <Sparkles size={17} />}
                <span className="font-medium">{label as string}</span>
              </div>
              <p className="text-xs text-warmgrey mt-2 leading-relaxed">
                {desc as string}
              </p>
            </Card>
          </Link>
        ))}
      </div>

      <Card className="p-6 mt-4 border-gold/40 bg-gold/5">
        <h3 className="font-display text-lg mb-2">The one thing to remember</h3>
        <p className="text-sm text-charcoal/85 max-w-3xl">
          Hard rules (capacity, wheelchair access, together / apart / guardian /
          locked tables) are <b>never</b> broken — if something is impossible the
          system tells you exactly what and why. Everything else — family
          cohesion, winter comfort, VIP placement — is optimised as far as the
          rules allow. When the guest list changes late, the re-run keeps every
          already-seated guest where they are.
        </p>
      </Card>
    </div>
  );
}
