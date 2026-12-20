"use client";
/**
 * Public RSVP page — the link each household receives (…/rsvp/WS-CODE).
 * No login. Attending toggles per member, plus-ones, accessibility updates.
 * Live: idempotent submission + re-optimization notice for the planner.
 */
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarHeart, Check, Heart, PartyPopper, Accessibility } from "lucide-react";
import { api, ApiError } from "@/lib/api";

interface RsvpInfo {
  wedding: { name: string; eventDate: string; venueName: string };
  household: { name: string };
  members: {
    guestId: string; name: string; ageGroup: string;
    rsvpStatus: string; wheelchair: boolean; dietary: string;
  }[];
}

export default function RsvpPage() {
  const params = useParams<{ code: string }>();
  const [pathKey,setPathKey] = useState("");
  useEffect(() => { setPathKey(window.location.pathname.split("/").filter(Boolean).pop() || ""); }, []);
  const code = params?.code === "view" ? pathKey : params?.code || "";
  const [info, setInfo] = useState<RsvpInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attending, setAttending] = useState<Record<string, boolean>>({});
  const [accessibility, setAccessibility] = useState<Record<string, boolean>>({});
  const [plusOnes, setPlusOnes] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{
    attending: number; needsReplan: boolean; message: string;
    plusOnesAdded: number;
  } | null>(null);
  const [idemKey, setIdemKey] = useState("");

  useEffect(() => {
    if (!code) return;
    api.public<RsvpInfo>(`/api/v1/public/rsvp/${code}`)
      .then((d) => {
        setInfo(d);
        const a: Record<string, boolean> = {};
        const w: Record<string, boolean> = {};
        d.members.forEach((m) => {
          a[m.guestId] = m.rsvpStatus === "confirmed";
          w[m.guestId] = m.wheelchair;
        });
        setAttending(a);
        setAccessibility(w);
        setIdemKey(`rsvp-${code}-${Date.now()}`);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load your invitation"));
  }, [code]);

  async function submit() {
    setBusy(true);
    try {
      const res = await api.public<{
        attending: number; needsReplan: boolean; message: string;
        plusOnesAdded: number;
      }>(`/api/v1/public/rsvp/${code}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attending,
          plusOnes,
          accessibility: Object.fromEntries(
            Object.entries(accessibility)
              .filter(([gid]) => attending[gid])
              .map(([gid, needed]) => [gid, needed])),
          idempotencyKey: idemKey,
        }),
      });
      setDone(res);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Submission failed — try again");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <Shell>
        <div className="card p-10 text-center">
          <h1 className="font-display text-2xl">Hmm, that link didn't work</h1>
          <p className="text-warmgrey text-sm mt-2">{error}</p>
          <p className="text-warmgrey text-sm mt-1">
            Please double-check the code on your invitation.
          </p>
        </div>
      </Shell>
    );
  }
  if (!info) {
    return (
      <Shell>
        <div className="text-warmgrey animate-pulse py-16 text-center">
          Loading your invitation…
        </div>
      </Shell>
    );
  }
  if (done) {
    return (
      <Shell>
        <div className="card p-10 text-center">
          <div className="w-14 h-14 mx-auto rounded-full bg-forest/10 grid place-items-center">
            <PartyPopper className="text-forest" size={26} />
          </div>
          <h1 className="font-display text-3xl mt-4">Thank you!</h1>
          <p className="text-warmgrey mt-2">{done.message}</p>
          <div className="text-sm text-warmgrey mt-4">
            {done.attending} attending{done.plusOnesAdded
              ? ` · ${done.plusOnesAdded} plus-one seat(s)` : ""}
          </div>
          {done.needsReplan && (
            <div className="mt-4 inline-flex items-center gap-2 text-xs bg-gold/10 text-gold-deep border border-gold/30 rounded-full px-4 py-1.5">
              <Heart size={13} />
              Your planner will adjust the seating plan around your reply
            </div>
          )}
        </div>
      </Shell>
    );
  }

  const attendingCount = Object.values(attending).filter(Boolean).length;

  return (
    <Shell>
      <div className="text-center mb-8">
        <div className="text-gold-deep text-xs font-semibold uppercase tracking-[0.2em]">
          Wedding invitation · RSVP
        </div>
        <h1 className="font-display text-4xl md:text-5xl mt-2 leading-tight">
          {info.wedding.name}
        </h1>
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm text-warmgrey mt-3">
          <span>{info.wedding.eventDate || "Date to be announced"}</span>
          <span>{info.wedding.venueName}</span>
        </div>
        <p className="text-warmgrey mt-4 max-w-md mx-auto">
          Dear <b>{info.household.name}</b> — please let us know who from your
          family can join. Seating is planned around your reply.
        </p>
      </div>

      <div className="card p-6 md:p-8 max-w-2xl mx-auto">
        <h2 className="font-display text-xl mb-4">Your family</h2>
        <div className="space-y-3">
          {info.members.map((m) => (
            <div key={m.guestId}
              className={`rounded-2xl border p-4 transition-colors ${
                attending[m.guestId]
                  ? "border-forest/30 bg-forest/5"
                  : "border-champagne bg-white/60"
              }`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium">
                    {m.name}
                    <span className="ml-2 text-xs text-warmgrey">
                      {m.ageGroup === "child" ? "child" :
                        m.ageGroup === "elderly" ? "elderly" : ""}
                    </span>
                  </div>
                  {m.dietary && (
                    <div className="text-xs text-warmgrey mt-0.5">dietary: {m.dietary}</div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {attending[m.guestId] && (
                    <label className="flex items-center gap-1.5 text-xs text-warmgrey cursor-pointer mr-2"
                      title="Check if this guest needs wheelchair-accessible seating">
                      <input aria-label={`Wheelchair access for ${m.name}`} type="checkbox" className="accent-gold w-4 h-4"
                        checked={!!accessibility[m.guestId]}
                        onChange={(e) => setAccessibility((p) => ({
                          ...p, [m.guestId]: e.target.checked }))} />
                      <Accessibility size={13} />
                    </label>
                  )}
                  <button
                    onClick={() => setAttending((p) => ({
                      ...p, [m.guestId]: !p[m.guestId] }))}
                    className={`px-4 py-1.5 rounded-full text-sm border transition-colors ${
                      attending[m.guestId]
                        ? "bg-forest text-ivory border-forest"
                        : "bg-white text-warmgrey border-champagne hover:border-gold"
                    }`}>
                    {attending[m.guestId] ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Check size={13} /> Joyfully accepts
                      </span>
                    ) : (
                      "Regretfully declines"
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 p-4 rounded-2xl bg-sand/60 border border-champagne/60">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-sm">Bringing extra guests?</div>
              <div className="text-xs text-warmgrey mt-0.5">
                Add up to 6 new guests. Seating depends on availability.
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button className="btn-ghost !px-3"
                onClick={() => setPlusOnes((p) => Math.max(0, p - 1))}>−</button>
              <span className="font-display text-xl w-6 text-center">{plusOnes}</span>
              <button className="btn-ghost !px-3"
                onClick={() => setPlusOnes((p) => Math.min(6, p + 1))}>+</button>
            </div>
          </div>
        </div>

        <button
          className="btn-primary w-full justify-center mt-6 !py-3 text-base"
          disabled={busy || info.members.length === 0 || (!attendingCount && plusOnes > 0)}
          onClick={submit}>
          {busy ? "Sending…" : attendingCount === 0 ? (plusOnes ? "Select a guest to bring a plus-one" : "Decline for everyone") : `Send RSVP · ${attendingCount + plusOnes} attending`}
        </button>
        <p className="text-center text-xs text-warmgrey mt-3">
          You can update your reply by reopening this link.
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen px-5 py-10">
      <div className="max-w-2xl mx-auto">
        <div className="flex justify-center mb-6">
          <div className="w-11 h-11 rounded-2xl bg-forest grid place-items-center">
            <CalendarHeart size={20} className="text-champagne" />
          </div>
        </div>
        {children}
        <div className="text-center text-xs text-warmgrey mt-10">
          Powered by WarmSeatAI — every guest has a place.
        </div>
      </div>
    </div>
  );
}
