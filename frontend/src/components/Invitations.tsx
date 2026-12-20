"use client";
import { useState } from "react";
import { Copy, Mail, Share2 } from "lucide-react";
import { api } from "@/lib/api";
import type { Household, Wedding } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { ErrorNote, Modal, Spinner } from "./ui";

export default function Invitations({wedding, close}: {wedding: Wedding; close: () => void}) {
  const [query, setQuery] = useState("");
  const {data, loading, error, refresh} = useApi<{households: Household[]}>(
    () => api.get(`/api/v1/weddings/${wedding.weddingId}/households`), [wedding.weddingId]);
  const needle = query.toLowerCase().trim();
  const rows = data?.households.filter(h => [h.name,...h.members.map(g=>g.name)]
    .some(name => name.toLowerCase().includes(needle))) ?? [];
  return <Modal open onClose={close} title="Share RSVP link" wide>
    <p className="text-sm mb-3">{wedding.name} · Send each link privately to the household shown. Anyone with it can change their RSVP.</p>
    <input className="input mb-3" type="search" placeholder="Find a household or guest" aria-label="Find a household or guest"
      autoFocus value={query} onChange={e=>setQuery(e.target.value)}/>
    {loading ? <Spinner label="Loading households…"/> : error ? <ErrorNote message={error} onRetry={refresh}/> :
      !data?.households.length ? <a href="/guests" className="btn-primary">Add guests to create links</a> :
      !rows.length ? <p>No matching household</p> :
      <div className="space-y-3 max-h-[50vh] overflow-y-auto">
        {rows.map(h=><Invitation key={h.householdId} household={h} wedding={wedding.name}/>)}
      </div>}
  </Modal>;
}

function Invitation({household:h, wedding}: {household:Household; wedding:string}) {
  const [message,setMessage] = useState("");
  const url = window.location.origin + "/rsvp/" + encodeURIComponent(h.inviteCode);
  const title = "RSVP for " + wedding;
  const text = `Hello ${h.name}, please confirm who will join us for ${wedding}.`;
  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage("Link copied"); }
    catch { setMessage("Select and copy the link below"); }
  }
  async function share() {
    try { await navigator.share({title,text,url}); }
    catch (e) { if ((e as Error).name !== "AbortError") setMessage("Select and copy the link below"); }
  }
  return <section className="border border-champagne/60 rounded-xl p-3">
    <strong>{h.name}</strong> <span className="text-xs">· {h.members.filter(g=>g.rsvpStatus==="pending").length} awaiting reply</span>
    <p className="text-sm mb-2">{h.members.map(g=>g.name).join(" · ")}</p>
    {h.inviteCode ? <>
      <div className="flex gap-2 flex-wrap items-center">
        <button className="btn-primary text-xs" onClick={copy}><Copy size={14}/>Copy link</button>
        <a className="btn-ghost text-xs" href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text+"\n"+url)}`}><Mail size={14}/>Draft email</a>
        {typeof navigator.share==="function" && <button className="btn-ghost text-xs" onClick={share}><Share2 size={14}/>Share</button>}
        <span role="status" className="text-sm">{message}</span>
      </div>
      {message.startsWith("Select") && <input className="input mt-2" readOnly aria-label="Private RSVP link" value={url} onFocus={e=>e.target.select()}/>}
    </> : <p>Invitation unavailable</p>}
  </section>;
}
