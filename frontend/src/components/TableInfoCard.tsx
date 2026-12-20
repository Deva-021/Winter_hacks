"use client";
/**
 * TableInfoCard — "everything about this table" in plain words.
 *
 * Shown when a planner clicks a table in the 3D hall, the floor map or the
 * table picker. It answers: who sits here, is it full, is it warm or cold,
 * can a wheelchair enter, and what should I fix?
 */
import { useMemo } from "react";
import {
  Accessibility, AlertTriangle, CheckCircle2, Flame, MapPin, Snowflake, Users2, X,
} from "lucide-react";
import type { Guest, SeatingPlan, VenueTable } from "@/lib/types";
import { buildTableInfo, guestFlags } from "@/lib/tableInfo";

export interface TableInfoCardProps {
  tableId: string | null;
  tables: VenueTable[];
  plan?: SeatingPlan | null;
  guests: Guest[];
  movedGuests?: string[];
  onGuestClick?: (guestId: string) => void;
  onClose?: () => void;
  className?: string;
  /** Hide the guest list (for narrow panels). */
  compact?: boolean;
}

const ZONE_CHIP: Record<string, string> = {
  warm: "bg-amber-500/12 text-amber-800 border-amber-500/30",
  neutral: "bg-sand text-charcoal border-champagne",
  draught: "bg-sky-500/12 text-sky-800 border-sky-500/30",
};

export default function TableInfoCard({
  tableId, tables, plan, guests = [], movedGuests = [],
  onGuestClick, onClose, className = "", compact = false,
}: TableInfoCardProps) {
  const info = useMemo(() => {
    const table = tables.find((t) => t.tableId === tableId);
    if (!table) return null;
    return buildTableInfo(table, plan, guests, movedGuests);
  }, [tableId, tables, plan, guests, movedGuests]);

  if (!info) return null;
  const movedSet = new Set(movedGuests);
  const { table } = info;

  return (
    <div className={`card p-5 ${className}`} data-table-info={table.tableId}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-deep">
            Table information
          </div>
          <h3 className="font-display text-lg leading-tight mt-0.5">{table.name}</h3>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-warmgrey hover:text-charcoal inline-flex items-center gap-1"
            aria-label="Close table information"
          >
            close <X size={12} />
          </button>
        )}
      </div>

      {/* chips */}
      <div className="flex flex-wrap gap-1.5 mt-3">
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${ZONE_CHIP[table.zone] || ZONE_CHIP.neutral}`}>
          {table.zone === "warm" ? <Flame size={11} /> : table.zone === "draught" ? <Snowflake size={11} /> : <MapPin size={11} />}
          {info.zoneLabel}
        </span>
        {info.flags.slice(1).map((f) => (
          <span
            key={f}
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              f === "Wheelchair access" ? "bg-emerald-500/10 text-emerald-800 border-emerald-500/30"
                : f === "VIP table" ? "bg-gold/12 text-gold-deep border-gold/30"
                : "bg-sand text-charcoal border-champagne"
            }`}
          >
            {f}
          </span>
        ))}
      </div>

      {/* fill bar */}
      <div className="mt-4">
        <div className="flex items-baseline justify-between text-sm">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Users2 size={14} className="text-forest" />
            {info.seatedCount} of {info.capacity} seats taken
          </span>
          <span className={`text-xs font-mono ${info.fill >= 100 ? "text-forest" : "text-warmgrey"}`}>
            {info.fill}% full
          </span>
        </div>
        <div className="mt-1.5 h-2.5 rounded-full bg-sand overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${
              info.fill >= 100 ? "bg-forest" : info.fill >= 70 ? "bg-gold" : "bg-gold/60"
            }`}
            style={{ width: `${info.fill}%` }}
          />
        </div>
      </div>

      {/* what this means */}
      <ul className="mt-4 space-y-1.5 text-[13px] text-charcoal/85">
        {info.meaning.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span className="text-gold mt-[3px]">•</span>
            <span>{line}</span>
          </li>
        ))}
      </ul>

      {/* alerts */}
      {info.alerts.length > 0 && (
        <div className="mt-3 rounded-xl border border-ember/30 bg-ember/5 px-3 py-2.5 text-[12.5px] text-ember space-y-1">
          {info.alerts.map((a, i) => (
            <div key={i} className="flex gap-2">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>{a}</span>
            </div>
          ))}
        </div>
      )}
      {info.alerts.length === 0 && info.seatedCount > 0 && table.zone !== "neutral" && (
        <div className="mt-3 rounded-xl border border-forest/25 bg-forest/5 px-3 py-2 text-[12.5px] text-forest flex items-center gap-2">
          <CheckCircle2 size={13} /> No comfort or access problem at this table.
        </div>
      )}

      {/* guests, grouped by family */}
      {!compact && (
        <div className="mt-4 pt-3 border-t border-champagne/60">
          <div className="text-xs font-semibold uppercase tracking-wide text-warmgrey mb-2">
            Who sits here
          </div>
          {info.groups.length === 0 && (
            <div className="text-[13px] text-warmgrey">
              No guests are seated at this table yet.
            </div>
          )}
          <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
            {info.groups.map((grp) => (
              <div key={grp.householdId}>
                <div className="text-[12px] font-semibold text-charcoal mb-1.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-gold" />
                  {grp.householdName}
                  <span className="text-warmgrey font-normal">· {grp.guests.length}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {grp.guests.map((g) => {
                    const flags = guestFlags(g, movedSet.has(g.guestId));
                    const Tag = onGuestClick ? "button" : "div";
                    return (
                      <Tag
                        key={g.guestId}
                        {...(onGuestClick ? { type: "button", onClick: () => onGuestClick(g.guestId) } : {})}
                        className={`text-left rounded-lg border px-2 py-1 text-[12px] leading-tight transition-colors ${
                          movedSet.has(g.guestId)
                            ? "border-orange-400/60 bg-orange-50 hover:bg-orange-100"
                            : "border-champagne bg-white/70 hover:bg-sand"
                        }`}
                      >
                        <span className="font-medium flex items-center gap-1">
                          {g.wheelchair && <Accessibility size={11} className="text-teal-700" />}
                          {g.name}
                        </span>
                        {flags.length > 0 && (
                          <span className="block text-[10px] text-warmgrey mt-0.5">
                            {flags.join(" · ")}
                          </span>
                        )}
                      </Tag>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {onGuestClick && info.seatedCount > 0 && (
            <div className="text-[11px] text-warmgrey mt-2.5">
              Tap a guest to see why they sit here.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
