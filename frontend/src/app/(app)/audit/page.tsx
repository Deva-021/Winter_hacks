"use client";
/** Audit log — every mutation, who did it, when. */
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type { AuditEvent } from "@/lib/types";
import { Card, EmptyState, ErrorNote, SectionTitle, Spinner } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export default function AuditPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const { data, refresh, error } = useApi<{ events: AuditEvent[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/audit`) : null), [wid]);

  if (error) return <ErrorNote message={error} onRetry={refresh} />;

  const events = data?.events || [];
  return (
    <div>
      <SectionTitle
        title="Audit log"
        subtitle="Who changed what, when — every mutation in this wedding."
      />
      {!data ? (
        <Spinner />
      ) : events.length === 0 ? (
        <EmptyState title="Nothing recorded yet"
          body="Actions like guest edits, plan approvals and RSVPs will appear here." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-warmgrey border-b border-champagne/60">
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e, i) => (
                  <tr key={i} className="table-row-hover border-b border-champagne/30 last:border-0">
                    <td className="px-4 py-2.5 text-warmgrey whitespace-nowrap">{fmtDate(e.ts)}</td>
                    <td className="px-4 py-2.5">{e.actor}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-mono text-xs bg-sand px-2 py-0.5 rounded">{e.action}</span>
                    </td>
                    <td className="px-4 py-2.5 text-warmgrey">{e.entity}</td>
                    <td className="px-4 py-2.5 text-xs text-warmgrey max-w-xs truncate">
                      {Object.entries(e.details || {}).slice(0, 3)
                        .map(([k, v]) => `${k}: ${String(v).slice(0, 40)}`).join(" · ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
