"use client";
/** Settings — exports, team members, mode info, danger zone. */
import { Download, FileText, Table2 } from "lucide-react";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type { Wedding } from "@/lib/types";
import { Badge, Card, ErrorNote, SectionTitle, Spinner, Toast } from "@/components/ui";

const EXPORTS = [
  { kind: "guest-assignments-csv", label: "Guest assignments", desc: "CSV — every guest with table, zone, accessibility", icon: Table2 },
  { kind: "table-lists-csv", label: "Table-wise lists", desc: "CSV — each table with its guests", icon: Table2 },
  { kind: "accessibility-csv", label: "Accessibility report", desc: "CSV — wheelchair and elderly seating check", icon: FileText },
  { kind: "planner-report-pdf", label: "Planner report", desc: "PDF — printable table lists for the venue", icon: FileText },
  { kind: "venue-layout-json", label: "Venue layout", desc: "JSON — tables and zones", icon: FileText },
];

export default function SettingsPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const { data, refresh, error } = useApi<{
    members: Wedding["members"]; yourRole: string;
  }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/members`) : null), [wid]);
  const [toast, setToast] = useState<{ m: string; k: "ok" | "err" } | null>(null);
  const [busy, setBusy] = useState("");
  const [inviteUsername, setInviteUsername] = useState("");
  const [inviteRole, setInviteRole] = useState("viewer");

  async function doExport(kind: string) {
    setBusy(kind);
    try {
      const res = await api.get<{ url: string; storage: string; filename: string }>(
        `/api/v1/weddings/${wid}/exports/${kind}`);
      if (res.storage === "local") {
        window.open(res.url, "_blank");
        setToast({ m: `Generated ${res.filename} (local file)`, k: "ok" });
      } else {
        window.open(res.url, "_blank");
        setToast({ m: `Generated ${res.filename} (pre-signed S3 link, 15 min)`, k: "ok" });
      }
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Export failed", k: "err" });
    } finally {
      setBusy("");
    }
  }

  async function invite() {
    if (!inviteUsername.trim()) return;
    try {
      await api.post(`/api/v1/weddings/${wid}/members`, {
        username: inviteUsername.trim().toLowerCase(), role: inviteRole,
      });
      setInviteUsername("");
      refresh();
      setToast({ m: `${inviteUsername} added as ${inviteRole}`, k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    }
  }

  if (error) return <ErrorNote message={error} onRetry={refresh} />;
  if (!data) return <Spinner />;

  return (
    <div>
      <SectionTitle title="Team & downloads" subtitle={wedding?.name} />

      <div className="grid lg:grid-cols-2 gap-4">
        {/* exports */}
        <Card className="p-6">
          <h3 className="font-display text-lg mb-4">Exports & reports</h3>
          <div className="space-y-2.5">
            {EXPORTS.map((e) => (
              <button key={e.kind} className="w-full flex items-center gap-3 p-3 rounded-xl border border-champagne hover:bg-sand/60 transition-colors text-left"
                disabled={busy === e.kind} onClick={() => doExport(e.kind)}>
                <e.icon size={17} className="text-gold-deep shrink-0" />
                <div className="flex-1">
                  <div className="text-sm font-medium">{e.label}</div>
                  <div className="text-xs text-warmgrey">{e.desc}</div>
                </div>
                <Download size={15} className="text-warmgrey" />
              </button>
            ))}
          </div>
        </Card>

        {/* team */}
        <Card className="p-6">
          <h3 className="font-display text-lg mb-1">Team & roles</h3>
          <p className="text-xs text-warmgrey mb-4">
            owner · planner · coordinator · viewer — enforced on every API call.
          </p>
          <div className="space-y-2">
            {data.members.map((m) => (
              <div key={m.username} className="flex items-center gap-3 text-sm">
                <div className="w-8 h-8 rounded-full bg-gold/15 grid place-items-center text-gold-deep text-xs font-semibold">
                  {(m.name || m.username).slice(0, 2).toUpperCase()}
                </div>
                <span className="flex-1">{m.name || m.username}</span>
                <Badge className={
                  m.role === "owner" ? "bg-forest/10 text-forest border-forest/25"
                    : "bg-sand text-warmgrey border-champagne"}>
                  {m.role}
                </Badge>
              </div>
            ))}
          </div>
          {data.yourRole === "owner" && (
            <div className="flex gap-2 mt-4">
              <input className="input" placeholder="username to add"
                value={inviteUsername} onChange={(e) => setInviteUsername(e.target.value)} />
              <select className="input !w-32" value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}>
                <option value="viewer">viewer</option>
                <option value="coordinator">coordinator</option>
                <option value="planner">planner</option>
              </select>
              <button className="btn-ghost" onClick={invite}>Add</button>
            </div>
          )}
        </Card>

        <Card className="p-6 lg:col-span-2">
          <h3 className="font-display text-lg">More tools</h3>
          <div className="flex flex-wrap gap-3 mt-3">
            <a className="btn-ghost" href="/agents">Planner activity</a>
            <a className="btn-ghost" href="/audit">Change history</a>
            <a className="btn-ghost" href="/guide">How to use WarmSeat</a>
          </div>
        </Card>
      </div>
      {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
    </div>
  );
}
