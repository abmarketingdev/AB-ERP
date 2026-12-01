"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, ArrowRight, Users, Copy, X, Share2, CalendarDays } from "lucide-react";
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet";
import { CalendarWeek } from "@/components/booking/calendar-week";
import { PageHeader } from "@/components/patterns/page-header";
import { QueryBoundary } from "@/components/patterns/query-boundary";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useLeads, useLeadCounts, useLeadMeta, useSendLeads, useAssignLeads, useDeleteLeads, useSetLeadLeader, useCreditLeads,
  type DeleteLeadsResult, type LeadQuery,
} from "@/lib/api/leads";
import { LEAD_STATUS_LABEL, type Lead, type LeadStatus } from "@/types/lead";
import { useCreditOptions } from "@/lib/api/recruitment";
import { MergeDuplicatesDialog } from "@/components/patterns/merge-duplicates-dialog";
import { AudienceExportDialog } from "@/components/patterns/audience-export";
import { ChannelMark, ChannelLabel } from "@/components/patterns/channel-mark";
import { PermissionGate } from "@/components/patterns/permission-gate";
import { errorMessage } from "@/lib/api/client";
import { ConfirmStep } from "@/components/patterns/confirm-step";
import { DateRangePicker } from "@/components/patterns/date-picker";
import { usePhone } from "@/lib/use-media-query";
import { contactLine } from "@/lib/phone";
import { formatPhone } from "@/lib/format";
import { LeadApplicationButton, ReferredBy } from "@/components/patterns/application-details";

/**
 * LEAD-01 — the samleinnboks.
 *
 * The one screen that is genuinely new in this SRS: every channel lands here
 * first, and nothing reaches the recruitment pipeline until somebody sends it
 * on. The table is therefore not a candidate list with a filter — it is a
 * worklist, and the primary action is a bulk one.
 *
 * Filtering and paging are server-side (recruitment-service, indexed per LEAD-08
 * filter). IFK-07 asks for under two seconds with 10 000 leads, and the footer
 * prints what the request actually cost so that claim can be checked rather than
 * asserted. Fifty rows a page is why the table is not virtualised: the DOM never
 * holds more than fifty, and a virtualiser over fifty rows adds work, not speed.
 *
 * Filters live in the URL (data contract l.210), so a filtered inbox can be
 * linked, bookmarked and survives a reload. Options come from `/leads/meta`.
 */

const PAGE_SIZE = 50;
const EMPTY: Set<string> = new Set();
const ALL = "alle";

/** Why some selected leads cannot be sent: only «Ny» leads go to recruitment (LEAD-08). */
function skippedReason(rows: Lead[]): string {
  const n = (st: LeadStatus) => rows.filter((l) => l.status === st).length;
  const parts = [
    n("sendt") && `${n("sendt")} er allerede sendt videre (finnes under Kandidater)`,
    n("duplikat") && `${n("duplikat")} er duplikat – slå sammen først`,
    n("forkastet") && `${n("forkastet")} er forkastet`,
  ].filter(Boolean);
  return `Bare leads med status «Ny» kan sendes. ${parts.join(" · ")}.`;
}

/** C1 (client 10.11): what «Slett» will do to the selection, counted so nobody is surprised. */
function deleteConsequence(rows: Lead[]): string {
  const n = rows.length;
  const sent = rows.filter((l) => l.status === "sendt").length;
  const who = n === 1 ? "Leadet" : `${n} leads`;
  const withCandidate = sent
    ? ` ${sent === 1 ? "1 av dem er" : `${sent} av dem er`} sendt videre: kandidaten slettes også fra tavlen, og et booket intervju avlyses uten melding til noen.`
    : "";
  return `${who} slettes for godt: navn, telefon, e-post, notater og meldinger fjernes i hele systemet.${withCandidate} Dette kan ikke angres.`;
}

/**
 * R3 (client 09.11): nothing is handed out automatically any more — a lead nobody
 * registered for themselves waits here until someone picks the recruiter with «Tildel».
 * A visible pill (not grey text) so the queue is easy to spot in the list.
 */
function Unassigned() {
  return <Badge className="bg-warning/10 text-warning-on-tint">Ikke tildelt</Badge>;
}

const STATUS_TONE: Record<LeadStatus, string> = {
  ny: "bg-[var(--ab-accent-3)] text-[var(--ab-accent-12)]",
  sendt: "bg-success/10 text-success",
  duplikat: "bg-warning/10 text-warning-on-tint",
  forkastet: "bg-muted text-muted-foreground line-through",
};

const CHANNEL_TONE: Record<string, string> = {
  betalt: "border-[var(--ab-accent-9)]/40",
  organisk: "border-success/40",
  stand: "border-warning/40",
};

const dateFmt = new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const numFmt = new Intl.NumberFormat("nb-NO");

/** One filter value, read from and written to the URL. */
function useUrlFilters() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const get = (k: string, fallback = "") => params.get(k) ?? fallback;
  const set = React.useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "" || v === ALL) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [params, router, pathname]);
  return { get, set };
}

function SamleinnboksPage() {
  const url = useUrlFilters();
  const [q, setQ] = React.useState(url.get("q"));
  const debouncedQ = url.get("q");
  const channel = url.get("channel", ALL);
  const status = url.get("status", ALL);
  const promoter = url.get("promoter", ALL);
  const assignedTo = url.get("assignedTo", ALL);
  const from = url.get("from");
  const to = url.get("to");
  const duplicatesOnly = url.get("duplicates") === "1";
  const page = Math.max(1, Number(url.get("page", "1")) || 1);
  const setChannel = (v: string) => url.set({ channel: v, page: null });
  const setStatus = (v: string) => url.set({ status: v, page: null });
  const setPromoter = (v: string) => url.set({ promoter: v, page: null });
  const setAssignedTo = (v: string) => url.set({ assignedTo: v, page: null });
  const setDuplicatesOnly = (v: boolean) => url.set({ duplicates: v ? "1" : null, page: null });
  const setPage = (fn: (p: number) => number) => url.set({ page: String(fn(page)) });
  // The selection belongs to the filter it was made under: change the filter and it is
  // gone (page 7 of the old result set is not page 7 of the new one). Derived, not reset
  // in an effect. Each filter setter clears `page` in the URL.
  const filterKey = [url.get("q"), url.get("channel"), url.get("status"), url.get("promoter"),
                     url.get("assignedTo"), url.get("from"), url.get("to"), url.get("duplicates")].join("|");
  const [selection, setSelection] = React.useState<{ key: string; ids: Set<string> }>({ key: "", ids: new Set() });
  const selected = selection.key === filterKey ? selection.ids : EMPTY;
  const setSelected = React.useCallback(
    (next: Set<string> | ((prev: Set<string>) => Set<string>)) =>
      setSelection((cur) => {
        const prev = cur.key === filterKey ? cur.ids : EMPTY;
        return { key: filterKey, ids: typeof next === "function" ? next(prev) : next };
      }),
    [filterKey]);
  const [mergeFor, setMergeFor] = React.useState<Lead | null>(null);
  const [audienceOpen, setAudienceOpen] = React.useState(false);
  const meta = useLeadMeta();
  const leaderNameOf = (id: string) => meta.data?.leaders?.find((l) => l.id === id)?.name;
  const phone = usePhone();
  // IFK-08 — on a phone the filters fold away behind one button so the first lead is on
  // the first screen; search stays out, it is the filter people actually use there.
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [assignTarget, setAssignTarget] = React.useState("");
  // AB-13: «Rekruttert av» is chosen apart from the owner («Tildel»); "__ingen__" = leave it empty.
  const [creditTarget, setCreditTarget] = React.useState("");
  const [leaderTarget, setLeaderTarget] = React.useState("");
  const [calendarOpen, setCalendarOpen] = React.useState(false);
  const [lastSend, setLastSend] = React.useState<{ sent: number; skipped: number } | null>(null);
  const [lastDelete, setLastDelete] = React.useState<DeleteLeadsResult | null>(null);
  const [lastAssign, setLastAssign] = React.useState<{ assigned: number; skipped: number } | null>(null);
  const kindByName = React.useMemo(
    () => Object.fromEntries((meta.data?.channels ?? []).map((c) => [c.name, c.kind])), [meta.data]);

  /*
   * Typing should not fire a request per keystroke against a 10 000-row corpus.
   * 250 ms is long enough to coalesce a word and short enough that the table
   * still feels like it is reacting to you.
   */
  React.useEffect(() => {
    const t = setTimeout(() => { if (q !== debouncedQ) url.set({ q, page: null }); }, 250);
    return () => clearTimeout(t);
  }, [q, debouncedQ, url]);

  const filter: LeadQuery = React.useMemo(
    () => ({
      q: debouncedQ || undefined,
      channel: channel === ALL ? undefined : channel,
      status: status === ALL ? undefined : status,
      promoter: promoter === ALL ? undefined : promoter,
      assignedTo: assignedTo === ALL ? undefined : assignedTo,
      from: from || undefined,
      to: to || undefined,
      duplicates: duplicatesOnly || undefined,
      page,
    }),
    [debouncedQ, channel, status, promoter, assignedTo, from, to, duplicatesOnly, page],
  );


  const leads = useLeads(filter);
  const counts = useLeadCounts();
  const send = useSendLeads();
  const assign = useAssignLeads();
  const setLeader = useSetLeadLeader();
  const credit = useCreditLeads();
  const creditOptions = useCreditOptions(selected.size > 0);
  const del = useDeleteLeads();

  const rows = leads.data?.rows ?? [];
  const total = leads.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /*
   * Only "Ny" leads can be sent on, so the bulk bar counts those separately
   * from the selection. Selecting 40 rows and being told "Send 12" is clearer
   * than a button that silently skips 28.
   */
  const selectedRows = rows.filter((l) => selected.has(l.id));
  // The same «Ny» rule applies to Tildel (LEAD-09): a sent lead has a candidate behind
  // it, and its owner is changed on the candidate so the person is never split in two.
  const sendable = selectedRows.filter((l) => l.status === "ny");
  const busy = send.isPending || assign.isPending || del.isPending || setLeader.isPending || credit.isPending;

  const activeFilters =
    [channel, status, promoter, assignedTo].filter((v) => v !== ALL).length +
    (debouncedQ ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0) + (duplicatesOnly ? 1 : 0);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => (prev.size === rows.length ? new Set() : new Set(rows.map((r) => r.id))));
  }

  function clearFilters() {
    setQ("");
    url.set({ q: null, channel: null, status: null, promoter: null, assignedTo: null, from: null, to: null,
              duplicates: null, page: null });
  }

  async function runSend() {
    const result = await send.mutateAsync({ ids: sendable.map((l) => l.id) });
    setLastSend(result);
    setLastDelete(null);
    setLastAssign(null);
    setSelected(new Set());
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Samleinnboks"
        description={
          counts.data
            ? `${numFmt.format(counts.data.byStatus.ny ?? 0)} nye av ${numFmt.format(counts.data.total)} leads`
              + (counts.data.unassigned ? ` · ${numFmt.format(counts.data.unassigned)} ikke tildelt` : "")
              + ` · ${numFmt.format(counts.data.duplicates)} mulige duplikater`
            : "Alle leads samles her før de sendes videre til rekruttering"
        }
        source="Meta, TikTok, Nav, Indeed, nettside og stand"
        lastUpdated={new Date()}
        actions={
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setAudienceOpen(true)}>
            <Share2 className="size-4" /> Eksporter målgruppe
          </Button>
        }
      />

      {/* ── Filters ─────────────────────────────────────────────────────────
          One compact, left-aligned row (master's design review): search · Kanal · Status ·
          Rekruttert av · Tildelt · Periode · Bare duplikater. On a phone the same controls
          stack behind one «Filtre» button, search stays out. */}
      <div className="flex flex-col gap-3">
        {phone && (
          <>
            <SearchBox value={q} onChange={setQ} />
            <Button variant="outline" className="h-11 w-full justify-between" aria-expanded={filtersOpen}
              aria-controls="innboks-filtre" onClick={() => setFiltersOpen((o) => !o)}>
              <span>Filtre{activeFilters > (debouncedQ ? 1 : 0) ? ` (${activeFilters - (debouncedQ ? 1 : 0)})` : ""}</span>
              <span className="text-xs text-muted-foreground">{filtersOpen ? "Skjul" : "Vis"}</span>
            </Button>
          </>
        )}

        <div id="innboks-filtre"
          className={phone ? (filtersOpen ? "flex flex-col gap-3" : "hidden") : "flex flex-wrap items-end gap-x-2 gap-y-3"}>
          {!phone && <div className="w-52"><SearchBox value={q} onChange={setQ} /></div>}
          <FilterSelect label="Kanal" value={channel} onChange={setChannel}
            options={(meta.data?.channels ?? []).map((c) => ({ value: c.key, label: c.name, node: <ChannelLabel channel={c.name} /> }))} />
          <FilterSelect label="Status" value={status} onChange={setStatus}
            options={(Object.keys(LEAD_STATUS_LABEL) as LeadStatus[]).map((s) => ({ value: s, label: LEAD_STATUS_LABEL[s] }))} />
          <FilterSelect label="Rekruttert av" value={promoter} onChange={setPromoter}
            options={(meta.data?.promoters ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          <FilterSelect label="Tildelt" value={assignedTo} onChange={setAssignedTo}
            options={[{ value: "__none__", label: "Ikke tildelt" },
                      ...(meta.data?.recruiters ?? []).map((r) => ({ value: r.id, label: r.name }))]} />
          {/* One period, one field (A1's DateRangePicker, compact for a filter bar). */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lead-period" className="text-xs text-muted-foreground">Periode</Label>
            <DateRangePicker id="lead-period" size="sm" from={from} to={to} aria-label="Periode"
              onChange={(r) => url.set({ from: r.from || null, to: r.to || null, page: null })} />
          </div>
          <label className="flex h-9 items-center gap-2 text-sm">
            <Checkbox checked={duplicatesOnly} onCheckedChange={(v) => setDuplicatesOnly(Boolean(v))} />
            Bare duplikater
          </label>
          {activeFilters > 0 && (
            <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={clearFilters}>
              <X className="size-4" /> Nullstill ({activeFilters})
            </Button>
          )}
        </div>
      </div>

      {/* ── Bulk actions (LEAD-08, LEAD-09) ─────────────────────────────── */}
      {selected.size > 0 && (
        <Card className="border-[var(--ab-accent-9)]/40">
          <CardContent className="flex flex-wrap items-center gap-3 py-3">
            <span className="text-sm font-medium">{selected.size} valgt</span>
            <Button size="sm" className="gap-1.5" disabled={!sendable.length || busy} onClick={runSend}>
              <ArrowRight className="size-4" />
              Send {sendable.length} til rekruttering
            </Button>
            <div className="flex items-center gap-2">
              <Select value={assignTarget} onValueChange={setAssignTarget}>
                <SelectTrigger size="sm" className="w-[11rem]" aria-label="Tildel til"><SelectValue placeholder="Velg kollega" /></SelectTrigger>
                <SelectContent>
                  {(meta.data?.recruiters ?? []).map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" className="gap-1.5" disabled={busy || !assignTarget || !sendable.length}
                onClick={async () => {
                  const result = await assign.mutateAsync({ ids: sendable.map((l) => l.id), assignTo: assignTarget });
                  setLastAssign({ assigned: result.assigned, skipped: result.skipped + (selected.size - sendable.length) });
                  setLastSend(null);
                  setLastDelete(null);
                  setSelected(new Set());
                }}>
                <Users className="size-4" /> Tildel {sendable.length}
              </Button>
            </div>
            {/* AB-13: who gets the credit («Rekruttert av») — the owner («Tildelt») stays as it is. */}
            <div className="flex items-center gap-2">
              <Select value={creditTarget} onValueChange={setCreditTarget}>
                <SelectTrigger size="sm" className="w-[11rem]" aria-label="Rekruttert av"><SelectValue placeholder="Rekruttert av" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ingen__">Ingen</SelectItem>
                  {(creditOptions.data ?? []).map((o) => <SelectItem key={o.id} value={o.id}>{o.name}{o.role === "leder" ? " (leder)" : o.role === "admin" ? " (admin)" : ""}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" className="gap-1.5" disabled={busy || !creditTarget}
                onClick={async () => {
                  const result = await credit.mutateAsync({ ids: [...selected], creditedTo: creditTarget === "__ingen__" ? null : creditTarget });
                  setLastAssign({ assigned: result.assigned, skipped: result.skipped });
                  setLastSend(null);
                  setLastDelete(null);
                  setSelected(new Set());
                }}>
                <Users className="size-4" /> Sett rekruttert av
              </Button>
              {credit.isError && <span role="alert" className="text-xs text-danger">{errorMessage(credit.error)}</span>}
            </div>
            {/* The leader (salgsleder) the candidate will meet — preselected when booking. */}
            <div className="flex items-center gap-2">
              <Select value={leaderTarget} onValueChange={setLeaderTarget}>
                <SelectTrigger size="sm" className="w-[11rem]" aria-label="Velg leder"><SelectValue placeholder="Velg leder" /></SelectTrigger>
                <SelectContent>
                  {(meta.data?.leaders ?? []).map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" className="gap-1.5" disabled={busy || !leaderTarget}
                onClick={async () => {
                  const result = await setLeader.mutateAsync({ ids: [...selected], leaderId: leaderTarget });
                  setLastAssign({ assigned: result.assigned, skipped: result.skipped });
                  setLastSend(null);
                  setLastDelete(null);
                  setSelected(new Set());
                }}>
                <Users className="size-4" /> Sett leder
              </Button>
              {/* Client 2026-11-02: see the leader's week before choosing him (busy blocks only). */}
              <Button size="sm" variant="ghost" className="gap-1.5" disabled={!leaderTarget}
                onClick={() => setCalendarOpen(true)}>
                <CalendarDays className="size-4" /> Se kalender
              </Button>
            </div>
            <ResponsiveSheet wide open={calendarOpen && !!leaderTarget} onOpenChange={setCalendarOpen}
              title={`${leaderNameOf(leaderTarget) ? `${leaderNameOf(leaderTarget)}s` : "Lederens"} kalender`}
              description="Bare når lederen er opptatt vises, ikke hva avtalene gjelder. Intervjutiden velges senere med «Book intervju».">
              {leaderTarget && <CalendarWeek leaderId={leaderTarget} leaderName={leaderNameOf(leaderTarget)} compact />}
            </ResponsiveSheet>
            {/* C1 (client 10.11): «Slett» really removes the person — the lead, its candidate,
                a booked interview, notes and messages — whatever the status. Irreversible, so
                the in-place confirmation asks for a typed word (08-DESIGN-REVIEW: never confirm()). */}
            <ConfirmStep
              trigger={`Slett ${selected.size}`}
              consequence={deleteConsequence(selectedRows)}
              confirmLabel="Slett for godt"
              typeToConfirm="SLETT"
              pending={del.isPending}
              onConfirm={async () => {
                const result = await del.mutateAsync({ ids: [...selected] });
                setLastDelete(result);
                setLastSend(null);
                setLastAssign(null);
                setSelected(new Set());
              }}
            />
            {sendable.length < selected.size && (
              <span className="text-xs text-muted-foreground">
                {skippedReason(selectedRows)}
              </span>
            )}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
              Avbryt valg
            </Button>
          </CardContent>
        </Card>
      )}

      {lastSend && (
        <p role="status" className="text-sm text-muted-foreground">
          {lastSend.sent === 1 ? "1 lead sendt" : `${lastSend.sent} leads sendt`} til rekruttering
          {lastSend.skipped > 0 && ` · ${lastSend.skipped} hoppet over (allerede behandlet eller duplikat av en kandidat — slå sammen først)`}
        </p>
      )}

      {/* Tildel: the row usually leaves my list (or keeps the same name when it was already
          theirs), so this line is the only visible result of the click. */}
      {lastAssign && (
        <p role="status" className="text-sm text-muted-foreground">
          {lastAssign.assigned === 1 ? "1 lead tildelt" : `${lastAssign.assigned} leads tildelt`}
          {lastAssign.skipped > 0 && ` · ${lastAssign.skipped} hoppet over (allerede tildelt denne personen, eller sendt videre — bytt rekrutterer på kandidaten i stedet)`}
        </p>
      )}

      {/* C1: a deleted lead leaves every list, so this banner is the only trace of the click —
          and it stays until it is closed, not a grey line that is easy to miss. */}
      {lastDelete && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-foreground">
          <p>
            <span className="font-medium">{lastDelete.deleted === 1 ? "1 lead slettet" : `${lastDelete.deleted} leads slettet`}</span>
            {lastDelete.candidates > 0 && ` · ${lastDelete.candidates === 1 ? "1 kandidat" : `${lastDelete.candidates} kandidater`} fjernet fra tavlen`}
            {lastDelete.interviewsCancelled > 0 && ` · ${lastDelete.interviewsCancelled === 1 ? "1 intervju" : `${lastDelete.interviewsCancelled} intervjuer`} avlyst uten melding`}
            {lastDelete.skipped > 0 && ` · ${lastDelete.skipped} hoppet over (allerede slettet)`}
            . Opplysningene er borte for godt.
          </p>
          <Button size="sm" variant="ghost" className="-mr-2 -mt-1 shrink-0" aria-label="Lukk meldingen" onClick={() => setLastDelete(null)}>
            <X className="size-4" />
          </Button>
        </div>
      )}

      {(send.isError || assign.isError || del.isError || setLeader.isError) && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(send.error ?? assign.error ?? del.error ?? setLeader.error)}
        </p>
      )}

      {/* ── Table ───────────────────────────────────────────────────────── */}
      <QueryBoundary
        query={leads}
        skeleton={<TableSkeleton />}
        isEmpty={(d) => d.rows.length === 0}
        emptyTitle={activeFilters ? "Ingen leads matcher filteret" : "Innboksen er tom"}
        emptyDescription={
          activeFilters
            ? "Prøv å fjerne et filter, eller utvid datoperioden."
            : "Alt er sendt videre. Nye leads fra Meta, TikTok, Nav, Indeed, nettsiden og stand dukker opp her automatisk."
        }
        // A1's mascot events: tomt fordi alt er gjort = allClear; tomt søk = empty.
        emptyPose={activeFilters ? "cloudwatching" : "hammock"}
      >
        {() => (
          <Card>
            <CardContent className="p-0">
              {phone ? (
                <LeadCards rows={rows} selected={selected} onToggle={toggle} onMerge={setMergeFor} />
              ) : (
              /* The table scrolls inside its own box so the header can stay put (sticky
                 only sticks inside the box that scrolls). */
              <div className="max-h-[calc(100vh-22rem)] min-h-[20rem] overflow-auto">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox
                          aria-label="Velg alle på siden"
                          checked={rows.length > 0 && selected.size === rows.length}
                          onCheckedChange={toggleAll}
                        />
                      </TableHead>
                      <TableHead>Navn</TableHead>
                      <TableHead>Kanal</TableHead>
                      <TableHead>Mottatt</TableHead>
                      <TableHead>Rekruttert av</TableHead>
                      <TableHead>Eier</TableHead>
                      <TableHead>Tildelt</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Duplikat</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((lead) => (
                      <TableRow key={lead.id} data-state={selected.has(lead.id) ? "selected" : undefined}>
                        <TableCell>
                          <Checkbox
                            aria-label={`Velg ${lead.name}`}
                            checked={selected.has(lead.id)}
                            onCheckedChange={() => toggle(lead.id)}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{lead.name}</div>
                          <div className="text-xs text-muted-foreground tabular-nums">{contactLine(lead.phone, lead.email)}</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`gap-1.5 ${CHANNEL_TONE[kindByName[lead.channel] ?? "organisk"]}`}>
                            <ChannelMark channel={lead.channel} />
                            {lead.channel}
                          </Badge>
                          {/* Campaign under its channel: they answer the same question (where from),
                              and one column fewer keeps the table inside 1440 px without scrolling. */}
                          {lead.campaign && <div className="mt-1 max-w-[12rem] truncate text-xs text-muted-foreground">{lead.campaign}</div>}
                          {lead.referredBy && <div className="mt-1 max-w-[14rem]"><ReferredBy name={lead.referredBy} /></div>}
                          <LeadApplicationButton lead={lead} />
                        </TableCell>
                        <TableCell className="text-sm tabular-nums text-muted-foreground">
                          {dateFmt.format(new Date(lead.receivedAt))}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{lead.promoter ?? "—"}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{lead.eier ?? "—"}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {lead.assignedTo ?? <Unassigned />}
                          {lead.leader && <span className="block text-xs">Leder: {lead.leader}</span>}
                        </TableCell>
                        <TableCell>
                          <Badge className={STATUS_TONE[lead.status]}>{LEAD_STATUS_LABEL[lead.status]}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {lead.duplicateOf.length > 0 ? (
                            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setMergeFor(lead)}>
                              <Copy className="size-3.5" /> {lead.duplicateOf.length}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              )}

              {/* Paging + the IFK-07 timing, stated rather than claimed. */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
                <span className="text-muted-foreground tabular-nums">
                  Viser {numFmt.format((page - 1) * PAGE_SIZE + 1)}–
                  {numFmt.format(Math.min(page * PAGE_SIZE, total))} av {numFmt.format(total)}
                  {leads.data ? ` · hentet på ${leads.data.tookMs} ms` : ""}
                </span>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" disabled={page <= 1 || leads.isFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}>Forrige</Button>
                  <span className="tabular-nums text-muted-foreground">Side {page} av {numFmt.format(pages)}</span>
                  <Button size="sm" variant="outline" disabled={page >= pages || leads.isFetching}
                    onClick={() => setPage((p) => p + 1)}>Neste</Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </QueryBoundary>

      <MergeDuplicatesDialog lead={mergeFor} onClose={() => setMergeFor(null)} />
      <AudienceExportDialog open={audienceOpen} onClose={() => setAudienceOpen(false)} />
    </div>
  );
}

/** IFK-08 — at phone width the inbox is a list of cards, never a squashed table. */
function LeadCards({ rows, selected, onToggle, onMerge }: {
  rows: Lead[]; selected: Set<string>; onToggle: (id: string) => void; onMerge: (l: Lead) => void;
}) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {rows.map((lead) => (
        <li key={lead.id} className="flex items-start gap-3 px-4 py-3" data-state={selected.has(lead.id) ? "selected" : undefined}>
          <Checkbox className="mt-1 size-5" aria-label={`Velg ${lead.name}`}
            checked={selected.has(lead.id)} onCheckedChange={() => onToggle(lead.id)} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate font-medium">{lead.name}</p>
              <Badge className={STATUS_TONE[lead.status]}>{LEAD_STATUS_LABEL[lead.status]}</Badge>
            </div>
            <p className="mt-0.5 truncate text-sm tabular-nums text-muted-foreground">{formatPhone(lead.phone)}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1"><ChannelMark channel={lead.channel} />{lead.channel}</span>
              <span>·</span>
              <span className="tabular-nums">{dateFmt.format(new Date(lead.receivedAt))}</span>
              <span>·</span>
              {lead.assignedTo ? <span>{lead.assignedTo}</span> : <Unassigned />}
              {lead.leader && <><span>·</span><span>Leder: {lead.leader}</span></>}
            </p>
            {lead.referredBy && <p className="mt-1"><ReferredBy name={lead.referredBy} /></p>}
            <LeadApplicationButton lead={lead} />
          </div>
          {lead.duplicateOf.length > 0 && (
            <Button size="sm" variant="outline" className="h-11 shrink-0 gap-1.5" onClick={() => onMerge(lead)}
              aria-label={`${lead.duplicateOf.length} mulige duplikater for ${lead.name}`}>
              <Copy className="size-4" /> {lead.duplicateOf.length}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Navn, e-post, telefon"
        className="h-9 pl-9" aria-label="Søk i samleinnboksen på navn, e-post eller telefon" />
    </div>
  );
}

function FilterSelect({
  label, value, onChange, options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string; node?: React.ReactNode }[];
}) {
  /*
   * The label has to be tied to the trigger with htmlFor/id. A bare <Label>
   * next to a Radix Select looks right and is useless: a screen reader
   * announces the control as "Alle, combobox" with no indication of what it
   * filters, and the design checklist requires every form control to be
   * associated with its label.
   */
  const id = React.useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} aria-label={label} className="h-9 min-w-[8.5rem] max-sm:w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Alle</SelectItem>
          {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.node ?? o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function TableSkeleton() {
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 py-4">
        {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
      </CardContent>
    </Card>
  );
}

/**
 * §2.2 — this module is grantable per user in /admin/tilganger, so the page
 * has to actually check it. Without this the toggle is decoration.
 */
export default function Samleinnboks() {
  return (
    <PermissionGate permission="leads.view">
      {/* useSearchParams needs a Suspense boundary to render statically (Next 16). */}
      <React.Suspense fallback={<TableSkeleton />}>
        <SamleinnboksPage />
      </React.Suspense>
    </PermissionGate>
  );
}
