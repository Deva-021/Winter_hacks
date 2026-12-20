"use client";
/** Guest directory: search, filters, sorting, CRUD, CSV import, households. */
import { useMemo, useRef, useState } from "react";
import {
  ChevronDown, Download, Pencil, Plus, Search, Trash2, Upload, Users2,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import { csvTemplate, parseGuestCsv } from "@/lib/csv";
import type { Guest, Household, RsvpStatus } from "@/lib/types";
import {
  Badge, Card, EmptyState, ErrorNote, Modal, SectionTitle, Spinner, Toast,
} from "@/components/ui";
import { STATUS_COLORS } from "@/lib/format";
import { DotMatrixBar } from "@/components/charts";

const AGE_LABEL: Record<string, string> = {
  child: "Child", adult: "Adult", elderly: "Elderly",
};

function GuestForm({
  initial, onSave, onClose,
}: {
  initial: Partial<Guest> | null;
  onSave: (data: Record<string, unknown>, expectedVersion?: number) => void;
  onClose: () => void;
}) {
  const [g, setG] = useState({
    name: initial?.name || "",
    householdId: initial?.householdId || "",
    householdName: initial?.householdName || "",
    rsvpStatus: initial?.rsvpStatus || ("pending" as RsvpStatus),
    ageGroup: initial?.ageGroup || "adult",
    wheelchair: initial?.wheelchair || false,
    vip: initial?.vip || false,
    dietary: initial?.dietary || "",
    notes: initial?.notes || "",
  });
  const set = (k: string, v: unknown) => setG((p) => ({ ...p, [k]: v }));
  return (
    <div className="space-y-4">
      <div>
        <label className="label">Full name</label>
        <input className="input" value={g.name}
          onChange={(e) => set("name", e.target.value)} autoFocus />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Household id</label>
          <input className="input" value={g.householdId}
            onChange={(e) => set("householdId", e.target.value)}
            placeholder="hh_sharma" />
        </div>
        <div>
          <label className="label">Household name</label>
          <input className="input" value={g.householdName}
            onChange={(e) => set("householdName", e.target.value)}
            placeholder="The Sharma Family" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">RSVP status</label>
          <select className="input" value={g.rsvpStatus}
            onChange={(e) => set("rsvpStatus", e.target.value)}>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="declined">Declined</option>
          </select>
        </div>
        <div>
          <label className="label">Age group</label>
          <select className="input" value={g.ageGroup}
            onChange={(e) => set("ageGroup", e.target.value)}>
            <option value="adult">Adult</option>
            <option value="child">Child</option>
            <option value="elderly">Elderly</option>
          </select>
        </div>
      </div>
      <div className="flex gap-5 text-sm">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={g.wheelchair}
            onChange={(e) => set("wheelchair", e.target.checked)}
            className="accent-gold w-4 h-4" />
          Wheelchair user
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={g.vip}
            onChange={(e) => set("vip", e.target.checked)}
            className="accent-gold w-4 h-4" />
          VIP
        </label>
      </div>
      <div>
        <label className="label">Dietary</label>
        <input className="input" value={g.dietary}
          onChange={(e) => set("dietary", e.target.value)}
          placeholder="vegetarian, jain, no-spice…" />
      </div>
      <div className="flex gap-2 justify-end pt-2">
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!g.name.trim()}
          onClick={() => onSave(g, initial?.version)}>
          {initial?.guestId ? "Save changes" : "Add guest"}
        </button>
      </div>
    </div>
  );
}

export default function GuestsPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<"name" | "household">("name");
  const [editing, setEditing] = useState<Partial<Guest> | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showHouseholds, setShowHouseholds] = useState(false);
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ m: string; k: "ok" | "err" } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data, loading, refresh, error } = useApi<{ guests: Guest[]; total: number }>(
    async () =>
      wid ? api.guestDirectory(wid) : null, [wid]);

  const guests = data?.guests || [];
  const confirmedCount =
    guests.filter((g) => g.rsvpStatus === "confirmed").length;
  const arrivedCount =
    guests.filter((g) => (g.checkedInAt ?? 0) > 0).length;
  const filtered = useMemo(() => {
    let out = guests;
    if (q.trim()) {
      const needle = q.toLowerCase();
      out = out.filter(
        (g) => g.name.toLowerCase().includes(needle) ||
          (g.householdName || "").toLowerCase().includes(needle));
    }
    if (status) out = out.filter((g) => g.rsvpStatus === status);
    out = [...out].sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : (a.householdName || "").localeCompare(b.householdName || "") ||
          a.name.localeCompare(b.name));
    return out;
  }, [guests, q, status, sort]);

  const { data: hh } = useApi<{ households: Household[] }>(
    async () => (showHouseholds && wid
      ? api.get(`/api/v1/weddings/${wid}/households`) : null),
    [showHouseholds, wid]);

  async function saveGuest(g: Record<string, unknown>, expectedVersion?: number) {
    setBusy(true);
    try {
      const body = { ...g, expectedVersion };
      if (editing?.guestId) {
        await api.patch(`/api/v1/weddings/${wid}/guests/${editing.guestId}`, body);
      } else {
        await api.post(`/api/v1/weddings/${wid}/guests`, body);
      }
      setEditing(null);
      refresh();
      setToast({ m: "Guest saved", k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  async function removeGuest(g: Guest) {
    if (!confirm(`Delete ${g.name}? This cannot be undone.`)) return;
    try {
      await api.delete(`/api/v1/weddings/${wid}/guests/${g.guestId}`);
      refresh();
      setToast({ m: `${g.name} removed`, k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    }
  }

  async function importCsv() {
    setBusy(true);
    try {
      const res = await api.post<{ imported: number; errors: { row: number; error: string }[] }>(
        `/api/v1/weddings/${wid}/guests/bulk`, { csv });
      setShowImport(false);
      setCsv("");
      refresh();
      setToast({
        m: `Imported ${res.imported} guest(s)` +
           (res.errors.length ? `, ${res.errors.length} rejected` : ""),
        k: res.errors.length ? "err" : "ok",
      });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setCsv(String(reader.result || ""));
    reader.readAsText(f);
  }

  const precheck = csv ? parseGuestCsv(csv) : null;

  return (
    <div>
      <SectionTitle
        title="Guests"
        subtitle={data ? `${data.total} guests · ${guests.filter((g) => g.rsvpStatus === "confirmed").length} confirmed` : undefined}
        right={
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost text-sm" onClick={() => setShowImport(true)}>
              <Upload size={15} /> Import CSV
            </button>
            <button className="btn-ghost text-sm" onClick={() => setShowHouseholds(true)}>
              <Users2 size={15} /> Households
            </button>
            <button className="btn-primary text-sm" onClick={() => setEditing({})}>
              <Plus size={15} /> Add guest
            </button>
          </div>
        }
      />
      {error && <ErrorNote message={error} onRetry={refresh} />}

      {guests.length > 0 && (
        <Card className="p-5 mb-4">
          <DotMatrixBar
            leftLabel={`${confirmedCount} / ${guests.length} guests attending`}
            rightLabel={`${Math.round((confirmedCount / guests.length) * 100)}% confirmed`}
            ticks={guests.map((g) => ({
              color: STATUS_COLORS[g.rsvpStatus] || "#C9A96A",
              title: `${g.name} — ${g.rsvpStatus}`,
            }))}
          />
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-warmgrey">
            {(["confirmed", "pending", "declined"] as const).map((s) => (
              <span key={s} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full"
                  style={{ background: STATUS_COLORS[s] }} />
                {s === "confirmed"
                  ? "Attending" : s === "pending" ? "Awaiting reply" : "Not attending"}
                <b className="text-charcoal">
                  {guests.filter((g) => g.rsvpStatus === s).length}
                </b>
              </span>
            ))}
            {arrivedCount > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-forest" />
                Checked in <b className="text-charcoal">{arrivedCount}</b>
              </span>
            )}
          </div>
        </Card>
      )}

      <Card className="p-4 mb-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-warmgrey" />
          <input className="input pl-9" placeholder="Search name or household…"
            value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input sm:w-40" value={status}
          onChange={(e) => setStatus(e.target.value)}>
          <option value="">All RSVP statuses</option>
          <option value="confirmed">Confirmed</option>
          <option value="pending">Pending</option>
          <option value="declined">Declined</option>
        </select>
        <select className="input sm:w-44" value={sort}
          onChange={(e) => setSort(e.target.value as "name" | "household")}>
          <option value="name">Sort by name</option>
          <option value="household">Sort by household</option>
        </select>
      </Card>

      {loading && !data ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={guests.length ? "No guests match your filters" : "No guests yet"}
          body={guests.length ? "Try clearing the search or filters."
            : "Add guests one by one, or import the guest list from CSV."}
          action={!guests.length ? (
            <div className="flex gap-2 justify-center">
              <button className="btn-primary" onClick={() => setEditing({})}>
                <Plus size={15} /> Add guest
              </button>
              <button className="btn-gold" onClick={() => setShowImport(true)}>
                <Upload size={15} /> Import CSV
              </button>
            </div>
          ) : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-warmgrey border-b border-champagne/60">
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Household</th>
                  <th className="px-4 py-3">RSVP</th>
                  <th className="px-4 py-3">Age</th>
                  <th className="px-4 py-3">Needs</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((g) => (
                  <tr key={g.guestId} className="table-row-hover border-b border-champagne/30 last:border-0">
                    <td className="px-4 py-2.5 font-medium">
                      {g.name}
                      {g.vip && <span className="ml-2 text-xs text-gold-deep">VIP</span>}
                    </td>
                    <td className="px-4 py-2.5 text-warmgrey">{g.householdName || "—"}</td>
                    <td className="px-4 py-2.5">
                      <Badge className={STATUS_COLORS[g.rsvpStatus]}>{g.rsvpStatus}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-warmgrey">{AGE_LABEL[g.ageGroup]}</td>
                    <td className="px-4 py-2.5">
                      <span className="flex gap-1.5">
                        {g.wheelchair && (
                          <Badge className="bg-forest/10 text-forest border-forest/25">♿ wheelchair</Badge>
                        )}
                        {g.dietary && (
                          <Badge className="bg-sand text-warmgrey border-champagne">{g.dietary}</Badge>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button className="p-1.5 text-warmgrey hover:text-charcoal"
                        title="Edit" onClick={() => setEditing(g)}>
                        <Pencil size={15} />
                      </button>
                      <button className="p-1.5 text-warmgrey hover:text-berry"
                        title="Delete" onClick={() => removeGuest(g)}>
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* -------- edit / create modal -------- */}
      <Modal open={!!editing} onClose={() => setEditing(null)}
        title={editing?.guestId ? `Edit ${editing.name}` : "Add guest"}>
        <GuestForm initial={editing} onSave={saveGuest} onClose={() => setEditing(null)} />
      </Modal>

      {/* -------- CSV import -------- */}
      <Modal open={showImport} onClose={() => setShowImport(false)} title="Import guests from CSV" wide>
        <div className="space-y-4">
          <p className="text-sm text-warmgrey">
            Columns: <code className="text-xs bg-sand px-1.5 py-0.5 rounded">
            name, householdId, householdName, rsvpStatus, ageGroup, wheelchair, vip, dietary</code>
          </p>
          <div className="flex gap-2">
            <button className="btn-ghost text-sm" onClick={() => fileRef.current?.click()}>
              <Upload size={14} /> Choose file
            </button>
            <button
              className="btn-ghost text-sm"
              onClick={() => {
                const blob = new Blob([csvTemplate()], { type: "text/csv" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "guest-template.csv";
                a.click();
              }}
            >
              <Download size={14} /> Download template
            </button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={onFile} />
          </div>
          <textarea className="input font-mono text-xs h-48" placeholder="…or paste CSV here"
            value={csv} onChange={(e) => setCsv(e.target.value)} />
          {precheck && (
            <div className="text-xs text-warmgrey">
              {precheck.rows.length} valid row(s) ready ·{" "}
              {precheck.errors.length === 0
                ? <span className="text-forest">no issues found</span>
                : <span className="text-ember">{precheck.errors.length} issue(s): {precheck.errors[0].error}</span>}
            </div>
          )}
          <button className="btn-primary w-full justify-center"
            disabled={!precheck?.rows.length || busy} onClick={importCsv}>
            Import {precheck?.rows.length || ""} guest(s)
          </button>
        </div>
      </Modal>

      {/* -------- households -------- */}
      <Modal open={showHouseholds} onClose={() => setShowHouseholds(false)}
        title="Households & invite links" wide>
        <div className="space-y-3 max-h-[60vh] overflow-y-auto">
          {(hh?.households || []).map((h) => (
            <div key={h.householdId} className="border border-champagne/60 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <div className="font-medium text-sm">{h.name}</div>
                <span className="text-xs font-mono bg-sand px-2 py-0.5 rounded">
                  {h.inviteCode}
                </span>
              </div>
              <div className="text-xs text-warmgrey mt-1">
                {h.members.map((m) => m.name).join(" · ")}
              </div>
            </div>
          ))}
          {!hh?.households?.length && (
            <div className="text-sm text-warmgrey text-center py-6">
              No households yet — they are created with your first guests.
            </div>
          )}
        </div>
      </Modal>

      {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
    </div>
  );
}
