"use client";
/**
 * Authenticated app shell: sidebar navigation, wedding switcher, top bar
 * with the mode badge (LOCAL vs AWS) and live activity polling.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  Activity, Bot, BookOpen, CalendarHeart, ClipboardList,
  LayoutDashboard, LogOut, Map, Radio, ScrollText, Settings, Users2,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useApp, storedWeddingId } from "@/lib/store";
import { useApi } from "@/lib/useApi";
import { api } from "@/lib/api";
import type { ActivityEvent, Wedding } from "@/lib/types";
import { fmtAgo } from "@/lib/format";

const NAV = [
  { href: "/dashboard", label: "Command center", icon: LayoutDashboard },
  { href: "/solution", label: "Solution map", icon: Activity },
  { href: "/guests", label: "Guests", icon: Users2 },
  { href: "/venue", label: "Seating studio", icon: Map },
  { href: "/constraints", label: "Family rules", icon: ClipboardList },
  { href: "/optimizer", label: "Create plan", icon: CalendarHeart },
  { href: "/live", label: "Arrivals", icon: Radio },
  { href: "/analytics", label: "Insights", icon: Activity },
  { href: "/settings", label: "Team & downloads", icon: Settings },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, signIn, signOut } = useAuth();
  const { wedding, setWedding } = useApp();
  const router = useRouter();
  const pathname = usePathname();

  const { data: list } = useApi<{ weddings: Wedding[] }>(
    async () => user ? api.get("/api/v1/weddings") : null,
    [user?.username, wedding?.weddingId],
  );

  // restore / auto-select the active wedding
  useEffect(() => {
    if (!list?.weddings) return;
    if (wedding)
      return;
    const stored = storedWeddingId();
    const found = list.weddings.find((w) => w.weddingId === stored);
    setWedding(found || list.weddings[0] || null);
  }, [list, wedding, setWedding]);

  // live activity (poll every 8s)
  const wid = wedding?.weddingId;
  const { data: activity } = useApi<{ activity: ActivityEvent[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/activity`) : null),
    [wid],
    { pollMs: 8000 },
  );

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center text-warmgrey">
        Loading…
      </div>
    );
  }
  if (!user) {
    return (
      <div className="min-h-screen grid place-items-center px-6 bg-cover bg-center" style={{backgroundImage:"linear-gradient(#10090475,#100904ac),url('/kashmir.webp')"}}>
        <div className="relative card p-10 w-full max-w-md text-center !bg-ivory ring-1 ring-amber-100 ring-offset-4 ring-offset-amber-800 shadow-2xl">
          <div aria-hidden="true" className="mb-4 text-amber-800 tracking-[.5em]">&#10087; &#10022; &#10087;</div>
          <h1 className="font-display text-2xl">Sign in required</h1>
          <p className="text-sm text-warmgrey mt-2 mb-6">
            {process.env.NEXT_PUBLIC_AUTH_MODE === "cognito"
              ? "Sign in or create a planner account to open your weddings."
              : "Local development mode — continue as the local dev planner."}
          </p>
          <button onClick={signIn} className="btn-primary mx-auto">
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex">
      {/* ---------------- sidebar ---------------- */}
      <aside className="studio-sidebar hidden md:flex flex-col w-60 shrink-0 border-r border-champagne/60 bg-white/50">
        <Link href="/" className="flex items-center gap-2.5 px-5 py-5">
          <div className="w-9 h-9 rounded-xl bg-forest grid place-items-center">
            <CalendarHeart size={18} className="text-champagne" />
          </div>
          <div className="leading-tight">
            <div className="font-display font-semibold">WarmSeatAI</div>
            <div className="text-[10px] uppercase tracking-widest text-gold-deep">
              Seating Solver
            </div>
          </div>
        </Link>
        <div className="px-4 pb-3">
          <label className="label">Wedding</label>
          <select
            className="input text-sm"
            value={wedding?.weddingId || ""}
            onChange={(e) => {
              const w = list?.weddings.find((x) => x.weddingId === e.target.value);
              setWedding(w || null);
            }}
          >
            {(list?.weddings || []).map((w) => (
              <option key={w.weddingId} value={w.weddingId}>
                {w.name}
              </option>
            ))}
            {!list?.weddings.length && <option value="">No wedding yet</option>}
          </select>
        </div>
        <nav className="px-3 py-2 space-y-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                aria-current={active ? "page" : undefined}
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm transition-colors ${
                  active
                    ? "bg-forest text-ivory font-medium"
                    : "text-charcoal/80 hover:bg-sand"
                }`}
              >
                <Icon size={16} />
                {label}
              </Link>
            );
          })}
          <details className="pt-2">
            <summary className="cursor-pointer text-sm px-3 py-2">More tools</summary>
            {[["/agents","Planner activity"],["/audit","Change history"],["/guide","Help"]].map(([href,label])=>
              <Link href={href} key={href} className="block text-sm py-2 pl-6 rounded-lg">{label}</Link>)}
          </details>
        </nav>
        <div className="mt-auto p-4 border-t border-champagne/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-gold/15 grid place-items-center text-gold-deep font-semibold text-xs">
              {user.name?.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="text-sm font-medium truncate">{user.name}</div>
              <div className="text-[11px] text-warmgrey truncate">
                {user.username}
              </div>
            </div>
            <button onClick={signOut} title="Sign out"
              className="text-warmgrey hover:text-charcoal">
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* ---------------- main ---------------- */}
      <div className="flex-1 min-w-0 flex flex-col">
        {process.env.NEXT_PUBLIC_AUTH_MODE !== "cognito" && <div className="text-xs text-center py-1 bg-sand">Local demo</div>}
        {list && list.weddings.length > 1 && <select aria-label="Active wedding" className="md:hidden input text-sm" value={wid || ""}
          onChange={e=>setWedding(list.weddings.find(w=>w.weddingId===e.target.value) || null)}>
          {list.weddings.map(w=><option key={w.weddingId} value={w.weddingId}>{w.name}</option>)}
        </select>}
        {/* mobile nav */}
        <div className="md:hidden flex gap-1 overflow-x-auto px-3 py-2 border-b border-champagne/60 bg-white/60">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap ${
                pathname.startsWith(href) ? "bg-forest text-ivory" : "bg-sand"
              }`}
            >
              <Icon size={13} />
              {label}
            </Link>
          ))}
        </div>
        <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto" key={wid}>{children}</main>

        {/* live activity ticker */}
        <footer className="border-t border-champagne/60 px-5 py-2 bg-white/50 flex items-center gap-3 overflow-hidden">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-warmgrey shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-forest animate-pulse" />
            Live
          </span>
          <div className="text-xs text-warmgrey truncate">
            {activity?.activity?.[0]
              ? `${fmtAgo(activity.activity[0].ts)} — ${activity.activity[0].message}`
              : "Waiting for activity…"}
          </div>
        </footer>
      </div>
    </div>
  );
}
