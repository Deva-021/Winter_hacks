"use client";
/** WarmSeatAI UI primitives — small, dependency-free, consistent. */
import { X } from "lucide-react";
import type { ReactNode } from "react";

export function Card({
  children, className = "",
}: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function SectionTitle({
  title, subtitle, right,
}: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5">
      <div>
        <h1 className="font-display text-2xl md:text-[28px] text-charcoal">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-warmgrey mt-1">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stat({
  label, value, hint, tone = "default",
}: {
  label: string; value: ReactNode; hint?: string;
  tone?: "default" | "good" | "warn" | "bad";
}) {
  const tones = {
    default: "text-charcoal",
    good: "text-forest",
    warn: "text-gold-deep",
    bad: "text-ember",
  };
  return (
    <Card className="p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-warmgrey">
        {label}
      </div>
      <div className={`font-display text-3xl mt-1 ${tones[tone]}`}>{value}</div>
      {hint && <div className="text-xs text-warmgrey mt-1">{hint}</div>}
    </Card>
  );
}

export function Badge({
  children, className = "",
}: { children: ReactNode; className?: string }) {
  return <span className={`badge ${className}`}>{children}</span>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-warmgrey text-sm py-8 justify-center">
      <span className="w-4 h-4 rounded-full border-2 border-gold border-t-transparent animate-spin" />
      {label || "Loading…"}
    </div>
  );
}

export function EmptyState({
  icon, title, body, action,
}: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-16 px-6">
      {icon && <div className="flex justify-center mb-3 text-gold">{icon}</div>}
      <h3 className="font-display text-xl text-charcoal">{title}</h3>
      {body && <p className="text-sm text-warmgrey mt-1 max-w-md mx-auto">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorNote({
  message, onRetry,
}: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-ember/30 bg-ember/5 px-4 py-3 text-sm text-ember flex items-center justify-between gap-4">
      <span>{message}</span>
      {onRetry && (
        <button onClick={onRetry} className="btn-ghost text-xs shrink-0">
          Retry
        </button>
      )}
    </div>
  );
}

export function Modal({
  open, onClose, title, children, wide,
}: {
  open: boolean; onClose: () => void; title: string;
  children: ReactNode; wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-charcoal/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog" aria-modal="true" aria-label={title}
        className={`card w-full !bg-ivory ${wide ? "max-w-2xl" : "max-w-md"} max-h-[85vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-champagne/60">
          <h3 className="font-display text-lg">{title}</h3>
          <button aria-label="Close" onClick={onClose} className="text-warmgrey hover:text-charcoal">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Toast({
  message, kind = "ok", onDone,
}: { message: string; kind?: "ok" | "err"; onDone: () => void }) {
  return (
    <div
      className={`fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-xl shadow-lift text-sm
        ${kind === "ok" ? "bg-forest text-ivory" : "bg-berry text-ivory"}`}
      onClick={onDone}
      role="status"
    >
      {message}
    </div>
  );
}
