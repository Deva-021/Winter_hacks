export function fmtDate(ts: number | string | undefined): string {
  if (!ts) return "—";
  const d = typeof ts === "number" ? new Date(ts) : new Date(String(ts));
  if (isNaN(d.getTime())) return String(ts); // ISO date strings pass through
  return d.toLocaleString(undefined, {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

export function fmtAgo(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export const STATUS_COLORS: Record<string, string> = {
  confirmed: "bg-forest/10 text-forest border-forest/25",
  pending: "bg-gold/10 text-gold-deep border-gold/30",
  declined: "bg-berry/10 text-berry border-berry/25",
};
