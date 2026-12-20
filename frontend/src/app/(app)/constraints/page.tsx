"use client";
/** Visual constraint builder — together/apart/nearby/warm/VIP/guardian/lock. */
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type {
  Constraint, ConstraintType, Guest, Priority, VenueTable,
} from "@/lib/types";
import {
  Badge, Card, EmptyState, ErrorNote, Modal, SectionTitle, Spinner, Toast,
} from "@/components/ui";

const TYPE_INFO: Record<ConstraintType, { label: string; hard: boolean; desc: string }> = {
  together: { label: "Must sit together", hard: true, desc: "Guests share one table (when priority is mandatory)." },
  separate: { label: "Must not sit together", hard: true, desc: "Guests never share a table. Always enforced." },
  nearby: { label: "Prefer nearby tables", hard: false, desc: "Tables physically close on the floor plan." },
  warm_zone: { label: "Prefer warm zone", hard: false, desc: "Steer these guests toward heater-side tables." },
  vip_table: { label: "Prefer VIP tables", hard: false, desc: "Head-table seating preference." },
  guardian: { label: "Guardian ↔ child", hard: false, desc: "Child should share the guardian's table." },
  lock: { label: "Lock to table", hard: true, desc: "Pin a guest to a specific table — the solver never moves them." },
};

export default function ConstraintsPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const { data, refresh, error } = useApi<{ constraints: Constraint[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/constraints`) : null), [wid]);
  const { data: guestsData } = useApi<{ guests: Guest[] }>(
    async () => (wid ? api.guestDirectory(wid) : null), [wid]);
  const { data: tablesData } = useApi<{ tables: VenueTable[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/tables`) : null), [wid]);

  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState<{
    type: ConstraintType; priority: Priority; guestIds: string[]; tableId: string;
  }>({ type: "together", priority: "mandatory", guestIds: [], tableId: "" });
  const [toast, setToast] = useState<{ m: string; k: "ok" | "err" } | null>(null);
  const [busy, setBusy] = useState(false);

  const guests = guestsData?.guests || [];
  const guestName = useMemo(() => {
    const m: Record<string, string> = {};
    guests.forEach((g) => (m[g.guestId] = g.name));
    return m;
  }, [guests]);

  async function addConstraint() {
    const f = form;
    const minGuests = form.type === "guardian" ? 2 : form.type === "lock" ? 1 : 2;
    if (f.guestIds.length < minGuests) {
      setToast({ m: `Select at least ${minGuests} guest(s)`, k: "err" });
      return;
    }
    if (f.type === "guardian" && f.guestIds.length !== 2) {
      setToast({ m: "Guardian takes exactly [guardian, child]", k: "err" });
      return;
    }
    if (f.type === "lock" && !f.tableId) {
      setToast({ m: "Choose the table to lock to", k: "err" });
      return;
    }
    setBusy(true);
    try {
      await api.post(`/api/v1/weddings/${wid}/constraints`, {
        type: f.type, priority: f.priority,
        guests: f.guestIds,
        ...(f.type === "lock" ? { params: { tableId: f.tableId } } : {}),
      });
      setShowNew(false);
      setForm({ type: "together", priority: "mandatory", guestIds: [], tableId: "" });
      refresh();
      setToast({ m: "Constraint added", k: "ok" });
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: Constraint) {
    if (!confirm("Remove this constraint?")) return;
    try {
      await api.delete(`/api/v1/weddings/${wid}/constraints/${c.constraintId}`);
      refresh();
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    }
  }

  if (error) return <ErrorNote message={error} onRetry={refresh} />;

  const constraints = data?.constraints || [];

  return (
    <div>
      <SectionTitle
        title="Constraints"
        subtitle="Hard rules are never broken by the solver; soft preferences are optimised with configurable weight."
        right={
          <button className="btn-primary text-sm" onClick={() => setShowNew(true)}
            disabled={!guests.length}>
            <Plus size={15} /> Add constraint
          </button>
        }
      />

      {!guests.length ? (
        <EmptyState title="Add guests first"
          body="Constraints reference your guest list — add or import guests to begin." />
      ) : constraints.length === 0 ? (
        <EmptyState
          title="No constraints yet"
          body="Create the rules that make this wedding yours: families that must sit together, uncles who must never share a table, wheelchair access, warm-zone preferences, and manual locks."
          action={
            <button className="btn-primary" onClick={() => setShowNew(true)}>
              <Plus size={15} /> Add your first constraint
            </button>
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {constraints.map((c) => {
            const info = TYPE_INFO[c.type];
            return (
              <Card key={c.constraintId} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">{info.label}</span>
                      <Badge className={info.hard
                        ? "bg-berry/10 text-berry border-berry/25"
                        : "bg-gold/10 text-gold-deep border-gold/30"}>
                        {info.hard ? "hard rule" : `soft · ${c.priority}`}
                      </Badge>
                    </div>
                    <div className="text-xs text-warmgrey mt-1">{info.desc}</div>
                    <div className="text-sm mt-2">
                      {c.guests.map((gid) => guestName[gid] || gid).join(" · ")}
                      {c.type === "lock" && (
                        <span className="text-warmgrey"> → locked to{" "}
                          <b>{tablesData?.tables.find((t) => t.tableId === c.params.tableId)?.name || c.params.tableId}</b>
                        </span>
                      )}
                    </div>
                  </div>
                  <button className="btn-danger text-xs shrink-0" onClick={() => remove(c)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={showNew} onClose={() => setShowNew(false)} title="New constraint" wide>
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Type</label>
              <select className="input" value={form.type}
                onChange={(e) => {
                  const t = e.target.value as ConstraintType;
                  setForm((f) => ({
                    ...f, type: t,
                    priority: TYPE_INFO[t].hard ? "mandatory" : "medium",
                  }));
                }}>
                {Object.entries(TYPE_INFO).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Priority</label>
              <select className="input" value={form.priority}
                onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as Priority }))}
                disabled={TYPE_INFO[form.type].hard}>
                {TYPE_INFO[form.type].hard ? (
                  <option value="mandatory">Mandatory (always enforced)</option>
                ) : (
                  <>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </>
                )}
              </select>
            </div>
          </div>
          {form.type === "lock" && (
            <div>
              <label className="label">Lock to table</label>
              <select className="input" value={form.tableId}
                onChange={(e) => setForm((f) => ({ ...f, tableId: e.target.value }))}>
                <option value="">Choose a table…</option>
                {(tablesData?.tables || []).map((t) => (
                  <option key={t.tableId} value={t.tableId}>
                    {t.name} (cap {t.capacity})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label">
              Guests {form.type === "guardian"
                ? "(select the guardian first, then the child)"
                : form.type === "together" && form.priority === "mandatory"
                  ? "(this group shares one table)"
                  : ""}
            </label>
            <div className="max-h-56 overflow-y-auto rounded-xl border border-champagne divide-y divide-champagne/40">
              {guests.map((g) => {
                const i = form.guestIds.indexOf(g.guestId);
                const checked = i >= 0;
                return (
                  <label key={g.guestId}
                    className="flex items-center gap-3 px-3 py-2 hover:bg-sand/60 cursor-pointer text-sm">
                    <input type="checkbox" className="accent-gold w-4 h-4" checked={checked}
                      onChange={() => setForm((f) => ({
                        ...f,
                        guestIds: checked
                          ? f.guestIds.filter((x) => x !== g.guestId)
                          : [...f.guestIds, g.guestId],
                      }))} />
                    <span className="flex-1">{g.name}</span>
                    <span className="text-xs text-warmgrey">{g.householdName}</span>
                    {form.type === "guardian" && checked && (
                      <Badge className="bg-forest/10 text-forest border-forest/25">
                        {i === 0 ? "guardian" : "child"}
                      </Badge>
                    )}
                  </label>
                );
              })}
            </div>
          </div>
          <button className="btn-primary w-full justify-center"
            disabled={busy} onClick={addConstraint}>
            Add constraint
          </button>
        </div>
      </Modal>
      {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
    </div>
  );
}
