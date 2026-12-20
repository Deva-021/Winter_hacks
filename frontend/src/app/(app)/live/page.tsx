"use client";
/**
 * Live Event Operations — event-day command view (refer.txt screen 06,
 * Velora + Invitación VIP references): arrival check-in with QR invites,
 * VIP watch list, last-minute cancellations with one-click re-planning,
 * and the live activity feed.
 */
import { useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type {
  ActivityEvent, Guest, Household, PlanSummary,
} from "@/lib/types";
import { Card, ErrorNote, SectionTitle, Spinner } from "@/components/ui";
import { CHART, ProgressRing } from "@/components/charts";
import { fmtAgo } from "@/lib/format";
import {
  AlertTriangle, CheckCircle2, Copy, QrCode, RefreshCw, Search, Undo2,
} from "lucide-react";

export default function LiveOpsPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "arrived" | "vip" | "special">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [qrHousehold, setQrHousehold] = useState<string | null>(null);

  const guestsApi = useApi<{ guests: Guest[] }>(
    async () => (wid ? api.guestDirectory(wid) : null),
    [wid]);
  const hhApi = useApi<{ households: Household[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/households`) : null),
    [wid]);
  const plansApi = useApi<{ plans: PlanSummary[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/plans`) : null),
    [wid]);
  const actApi = useApi<{ activity: ActivityEvent[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/activity`) : null),
    [wid]);

  const guests = guestsApi.data?.guests || [];
  const confirmed = useMemo(
    () => guests.filter((g) => g.rsvpStatus === "confirmed"), [guests]);
  const arrived = confirmed.filter((g) => (g.checkedInAt ?? 0) > 0);
  const vipArrived = confirmed.filter(
    (g) => g.vip && (g.checkedInAt ?? 0) > 0).length;
  const approvedPlan = (plansApi.data?.plans || []).find((p) => p.status === "approved");
  const needsReplan = approvedPlan
    ? confirmed.length > approvedPlan.seated : false;

  const shown = useMemo(() => {
    let list = confirmed;
    if (filter === "arrived") list = list.filter((g) => (g.checkedInAt ?? 0) > 0);
    if (filter === "vip") list = list.filter((g) => g.vip);
    if (filter === "special")
      list = list.filter((g) => g.wheelchair || g.ageGroup === "elderly");
    if (q.trim())
      list = list.filter((g) => g.name.toLowerCase().includes(q.trim().toLowerCase()));
    return list;
  }, [confirmed, filter, q]);

  const households = hhApi.data?.households || [];
  const qrHh = households.find((h) => h.householdId === qrHousehold) || null;
  const qrLink = qrHh
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/rsvp/${qrHh.inviteCode}`
    : "";

  if (guestsApi.error) return <ErrorNote message={guestsApi.error} onRetry={guestsApi.refresh} />;
  if (!guestsApi.data && wid) return <Spinner label="Loading the guest list…" />;

  async function checkIn(g: Guest, checkIn = true) {
    setBusy(g.guestId);
    setToast(null);
    try {
      await api.post(
        `/api/v1/weddings/${wid}/guests/${g.guestId}/checkin`,
        { checkIn });
      guestsApi.refresh();
      actApi.refresh();
      setToast(`${g.name} ${checkIn ? "checked in" : "checked out"}`);
    } catch (e) {
      setToast(e instanceof ApiError ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function cancelGuest(g: Guest) {
    setBusy(g.guestId);
    setToast(null);
    try {
      await api.patch(`/api/v1/weddings/${wid}/guests/${g.guestId}`, {
        expectedVersion: g.version, rsvpStatus: "declined",
      });
      guestsApi.refresh();
      actApi.refresh();
      setToast(`${g.name} marked not attending — re-run the optimizer`);
    } catch (e) {
      setToast(e instanceof ApiError ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <SectionTitle
        title="Live Event Operations"
        subtitle="Event-day arrivals, QR check-in and last-minute changes"
      />

      {needsReplan && (
        <Card className="p-4 mb-4 border-gold/50 bg-gold/5 flex flex-wrap items-center gap-3">
          <AlertTriangle size={18} className="text-gold-deep" />
          <div className="flex-1 text-sm">
            <b>Guest list changed since the approved plan</b> —{" "}
            {confirmed.length} confirmed vs {approvedPlan?.seated} seated.
            The Live Operations agent is ready to re-optimize without
            disturbing seated guests.
          </div>
          <a href="/optimizer" className="btn-primary text-sm">
            <RefreshCw size={14} /> Re-run optimizer
          </a>
        </Card>
      )}

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <Card className="p-5 flex items-center gap-4">
          <ProgressRing value={arrived.length} max={Math.max(1, confirmed.length)}
            size={78} color={CHART.forest} />
          <div>
            <div className="font-display text-2xl">{arrived.length}</div>
            <div className="text-xs text-warmgrey">of {confirmed.length} confirmed<br />checked in</div>
          </div>
        </Card>
        <Card className="p-5 flex items-center gap-4">
          <ProgressRing value={vipArrived}
            max={Math.max(1, confirmed.filter((g) => g.vip).length)}
            size={78} color={CHART.gold} />
          <div>
            <div className="font-display text-2xl">{vipArrived}</div>
            <div className="text-xs text-warmgrey">VIPs arrived</div>
          </div>
        </Card>
        <Card className="p-5 flex items-center gap-4">
          <ProgressRing
            value={confirmed.filter((g) => g.wheelchair && (g.checkedInAt ?? 0) > 0).length}
            max={Math.max(1, confirmed.filter((g) => g.wheelchair).length)}
            size={78} color={CHART.soft} />
          <div>
            <div className="font-display text-2xl">
              {confirmed.filter((g) => g.wheelchair && (g.checkedInAt ?? 0) > 0).length}
              /{confirmed.filter((g) => g.wheelchair).length}
            </div>
            <div className="text-xs text-warmgrey">wheelchair arrivals<br />(accessible tables)</div>
          </div>
        </Card>
        <Card className="p-5 flex items-center gap-4">
          <ProgressRing
            value={confirmed.filter((g) => g.ageGroup === "elderly" && (g.checkedInAt ?? 0) > 0).length}
            max={Math.max(1, confirmed.filter((g) => g.ageGroup === "elderly").length)}
            size={78} color={CHART.berry} />
          <div>
            <div className="font-display text-2xl">
              {confirmed.filter((g) => g.ageGroup === "elderly" && (g.checkedInAt ?? 0) > 0).length}
              /{confirmed.filter((g) => g.ageGroup === "elderly").length}
            </div>
            <div className="text-xs text-warmgrey">elderly arrivals<br />(warm zone)</div>
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-4">
        {/* ---------------- arrivals list ---------------- */}
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="relative flex-1 min-w-[180px]">
              <Search size={14}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-warmgrey" />
              <input className="input !pl-8 !py-1.5 text-sm"
                placeholder="Search guests…" value={q}
                onChange={(e) => setQ(e.target.value)} />
            </div>
            {(["all", "arrived", "vip", "special"] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${
                  filter === f
                    ? "bg-forest text-ivory border-forest"
                    : "bg-white border-champagne text-charcoal hover:bg-sand"}`}>
                {f === "special" ? "access needs" : f}
              </button>
            ))}
          </div>
          {toast && (
            <div className="text-xs bg-forest/5 border border-forest/20 text-forest rounded-lg px-3 py-2 mb-3">
              {toast}
            </div>
          )}
          <div className="max-h-[430px] overflow-y-auto space-y-1.5 pr-1">
            {shown.slice(0, 60).map((g) => {
              const in_ = (g.checkedInAt ?? 0) > 0;
              return (
                <div key={g.guestId}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                    in_ ? "border-forest/25 bg-forest/5" : "border-champagne/60 bg-white"}`}>
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    in_ ? "bg-forest" : "bg-champagne"}`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">
                      {g.name}
                      {g.vip && <span className="ml-1.5 text-gold-deep">★</span>}
                      {g.wheelchair && <span title="wheelchair"> ♿</span>}
                      {g.ageGroup === "elderly" && (
                        <span title="elderly" className="text-xs text-warmgrey ml-1">senior</span>
                      )}
                    </div>
                    <div className="text-[11px] text-warmgrey truncate">
                      {g.householdName || g.householdId}
                      {in_ && ` · arrived ${fmtAgo(g.checkedInAt!)}`}
                    </div>
                  </div>
                  {in_ ? (
                    <div className="flex gap-1.5">
                      <button className="btn-ghost text-xs" disabled={busy === g.guestId}
                        onClick={() => checkIn(g, false)} title="Undo check-in">
                        <Undo2 size={13} />
                      </button>
                      <span className="text-xs text-forest font-medium flex items-center gap-1">
                        <CheckCircle2 size={14} /> in
                      </span>
                    </div>
                  ) : (
                    <div className="flex gap-1.5">
                      <button className="btn-ghost text-xs" disabled={busy === g.guestId}
                        onClick={() => cancelGuest(g)}
                        title="Mark not attending (cancels)">
                        ✕
                      </button>
                      <button className="btn-primary text-xs !py-1 !px-2.5"
                        disabled={busy === g.guestId}
                        onClick={() => checkIn(g, true)}>
                        Check in
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {!shown.length && (
              <div className="text-sm text-warmgrey py-6 text-center">
                No guests match — try another filter.
              </div>
            )}
          </div>
          {confirmed.length > 60 && (
            <div className="text-[11px] text-warmgrey mt-2">
              Showing first 60 of {shown.length} — refine the search to find
              someone specific.
            </div>
          )}
        </Card>

        {/* ---------------- right rail ---------------- */}
        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="font-display text-lg mb-1 flex items-center gap-2">
              <QrCode size={18} className="text-forest" /> QR invitations
            </h3>
            <p className="text-xs text-warmgrey mb-3">
              Each household has a personal QR code linking to their RSVP
              page — guests show it at the door, and any QR-scanner app
              opens it.
            </p>
            <select className="input text-sm mb-3" value={qrHousehold || ""}
              onChange={(e) => setQrHousehold(e.target.value || null)}>
              <option value="">Choose a household…</option>
              {households.slice(0, 200).map((h) => (
                <option key={h.householdId} value={h.householdId}>
                  {h.name || h.householdId}
                </option>
              ))}
            </select>
            {qrHh ? (
              <div className="flex flex-col items-center">
                <div className="p-3 bg-white rounded-2xl border border-champagne">
                  <QRCodeSVG value={qrLink} size={148} level="M" />
                </div>
                <div className="font-mono text-sm mt-2.5">{qrHh.inviteCode}</div>
                <button className="btn-ghost text-xs mt-1.5"
                  onClick={() => navigator.clipboard?.writeText(qrLink)}>
                  <Copy size={12} /> copy invite link
                </button>
              </div>
            ) : (
              <div className="text-xs text-warmgrey text-center py-4">
                Select a household to render its QR code.
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="font-display text-lg mb-3">Live activity</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {(actApi.data?.activity || []).slice(0, 12).map((e, i) => (
                <div key={i} className="flex gap-2.5 text-sm">
                  <span className="text-[10px] text-warmgrey shrink-0 pt-0.5 w-12 text-right">
                    {fmtAgo(e.ts)}
                  </span>
                  <span className="text-charcoal/85">{e.message}</span>
                </div>
              ))}
              {!(actApi.data?.activity || []).length && (
                <div className="text-sm text-warmgrey">No activity yet.</div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
