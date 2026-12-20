"use client";
/** Optimization workspace: configure, run, watch progress, job history. */
import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Play, Settings2, XCircle } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/lib/store";
import type { Job } from "@/lib/types";
import {
  Badge, Card, ErrorNote, SectionTitle, Spinner, Toast,
} from "@/components/ui";
import { fmtAgo } from "@/lib/format";

const defaults:Record<string,number> = {household:10, relationship:6, thermal:8, distance:4, vip:5, stability:12, spread:1};
const WEIGHTS: { key: string; label: string; help: string }[] = [
  { key: "household", label: "Family cohesion", help: "Keeping a household on one table" },
  { key: "relationship", label: "Relationships", help: "Together/nearby/guardian preferences" },
  { key: "thermal", label: "Winter comfort", help: "Elderly away from draughts, near heaters" },
  { key: "distance", label: "Walking distance", help: "Elderly near the entrance" },
  { key: "vip", label: "VIP seating", help: "Head tables for VIPs" },
  { key: "stability", label: "Stability", help: "Not moving guests who are already seated" },
  { key: "spread", label: "Table fill", help: "Using fewer, fuller tables" },
];

export default function OptimizerPage() {
  const { wedding } = useApp();
  const wid = wedding?.weddingId || "";
  const [showWeights, setShowWeights] = useState(false);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [timeLimit, setTimeLimit] = useState(12);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ m: string; k: "ok" | "err" } | null>(null);

  const { data, refresh, error } = useApi<{ jobs: Job[] }>(
    async () => (wid ? api.get(`/api/v1/weddings/${wid}/optimization/jobs`) : null),
    [wid], { pollMs: 3000 });

  const jobs = data?.jobs || [];
  const running = jobs.find((j) => j.status === "QUEUED" || j.status === "RUNNING");

  async function run() {
    setBusy(true);
    try {
      const key = `run-${Date.now()}`;
      const job = await api.post<Job>(
        `/api/v1/weddings/${wid}/optimization/jobs`,
        { weights, timeLimitSec: timeLimit }, key);
      setToast({
        m: job.status === "SUCCEEDED"
          ? `Plan v${job.result?.planVersion} generated (${(job.result?.metrics?.runtimeMs || 0) / 1000}s)`
          : `Job submitted (${job.status})`,
        k: "ok",
      });
      refresh();
    } catch (e) {
      setToast({ m: e instanceof ApiError ? e.message : "Failed", k: "err" });
    } finally {
      setBusy(false);
    }
  }

  if (error) return <ErrorNote message={error} onRetry={refresh} />;

  return (
    <div>
      <SectionTitle
        title="Seating optimizer"
        subtitle="Create a draft and review changes before approval."
        right={
          <div className="flex gap-2">
            <button className="btn-ghost text-sm" onClick={() => setShowWeights((s) => !s)}>
              <Settings2 size={15} /> Weights
            </button>
            <button className="btn-primary text-sm" onClick={run}
              disabled={busy || !wid}>
              <Play size={15} /> Generate plan
            </button>
          </div>
        }
      />

      {running && (
        <Card className="p-5 mb-5">
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="font-medium">
              Optimizing… {running.stage?.replace(/-/g, " ")}
            </span>
            <span className="text-warmgrey">{running.progress}%</span>
          </div>
          <div className="h-2 rounded-full bg-sand overflow-hidden">
            <div className="h-full bg-forest rounded-full transition-all duration-500"
              style={{ width: `${running.progress}%` }} />
          </div>
          <div className="text-xs text-warmgrey mt-2">
            load → validate → solve → validate → compare → persist
          </div>
        </Card>
      )}

      <details className="card p-4 mb-4 text-sm">
        <summary className="cursor-pointer font-medium">How the solver handles a full hall</summary>
        <div className="grid md:grid-cols-3 gap-4 mt-4">
          <div><b>One warm seat left</b><p>An older guest can take it if access, locks and family rules allow. A neutral table is the next choice.</p></div>
          <div><b>Three late replies</b><p>The solver tries open seats first. A mandatory family group needs three places at one table.</p></div>
          <div><b>No accessible seat</b><p>If every accessible seat is locked, add accessible capacity before rerunning the plan.</p></div>
        </div>
      </details>
      {showWeights && (
        <Card className="p-5 mb-5">
          <h3 className="font-display text-lg mb-1">Soft-constraint weights</h3>
          <p className="text-xs text-warmgrey mb-4">
            Hard rules (capacity, wheelchair, separation, locks) are never traded —
            winter comfort first protects elders from draughts, then stability limits moves. Set either to zero to disable its priority.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
            {WEIGHTS.map((w) => (
              <div key={w.key}>
                <div className="flex justify-between text-sm">
                  <span>{w.label}</span>
                  <span className="font-mono text-warmgrey">
                    {weights[w.key] ?? defaults[w.key]}
                  </span>
                </div>
                <input type="range" min={0} max={30} className="w-full accent-gold"
                  value={weights[w.key] ?? defaults[w.key]}
                  onChange={(e) => setWeights((p) => ({
                    ...p, [w.key]: Number(e.target.value) }))} />
                <div className="text-[11px] text-warmgrey">{w.help}</div>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3 mt-4 max-w-xs">
            <label className="label !mb-0">Solver time limit</label>
            <input type="range" min={5} max={30} className="flex-1 accent-gold"
              value={timeLimit} onChange={(e) => setTimeLimit(Number(e.target.value))} />
            <span className="font-mono text-sm">{timeLimit}s</span>
          </div>
        </Card>
      )}

      {!data ? (
        <Spinner />
      ) : jobs.length === 0 ? (
        <Card className="p-10 text-center text-warmgrey">
          No optimization runs yet. Hit <b>Generate plan</b> and watch the
          workflow go — the result lands here with a full score breakdown.
        </Card>
      ) : (
        <div className="space-y-3">
          {jobs.map((j) => {
            const ok = j.status === "SUCCEEDED" && j.result?.status === "FEASIBLE";
            const infeasible = j.status === "SUCCEEDED" && j.result?.status !== "FEASIBLE";
            return (
              <Card key={j.jobId} className="p-4">
                <div className="flex flex-wrap items-center gap-3">
                  {ok ? (
                    <CheckCircle2 size={18} className="text-forest" />
                  ) : infeasible ? (
                    <XCircle size={18} className="text-ember" />
                  ) : j.status === "FAILED" ? (
                    <XCircle size={18} className="text-berry" />
                  ) : (
                    <span className="w-4 h-4 rounded-full border-2 border-gold border-t-transparent animate-spin" />
                  )}
                  <div className="flex-1 min-w-[140px]">
                    <div className="text-sm font-medium">
                      {j.input?.guestCount} guests ·{" "}
                      {j.result?.status || j.status}
                      {j.result?.planVersion && (
                        <> · <a className="text-forest underline"
                          href={`/plans/${j.result.planVersion}`}>
                          Plan v{j.result.planVersion}
                        </a></>
                      )}
                    </div>
                    <div className="text-xs text-warmgrey mt-0.5">
                      {fmtAgo(j.createdAt)}
                      {j.result?.score !== undefined && ` · score ${j.result.score}`}
                      {j.result?.movedFromPrevious !== undefined &&
                        ` · ${j.result.movedFromPrevious} moved`}
                      {j.result?.metrics?.runtimeMs !== undefined &&
                        ` · ${(j.result.metrics.runtimeMs / 1000).toFixed(1)}s`}
                    </div>
                    {j.status === "FAILED" && (
                      <div className="text-xs text-ember mt-1">{j.failureReason}</div>
                    )}
                    {infeasible && j.result?.violations?.[0] && (
                      <div className="text-xs text-ember mt-1">
                        {j.result.violations[0].message}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Badge className={
                      j.status === "SUCCEEDED"
                        ? "bg-forest/10 text-forest border-forest/25"
                        : j.status === "FAILED"
                          ? "bg-berry/10 text-berry border-berry/25"
                          : "bg-gold/10 text-gold-deep border-gold/30"}>
                      {j.status}
                    </Badge>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {toast && <Toast message={toast.m} kind={toast.k} onDone={() => setToast(null)} />}
    </div>
  );
}
