"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/patterns/page-header";
import { QueryBoundary } from "@/components/patterns/query-boundary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useCandidates, useCreateCandidate, useNewCandidateMeta, useStages } from "@/lib/api/recruitment";
import { useHasPermission } from "@/lib/permissions";
import { useBoardLeads, useTakeLead } from "@/lib/api/leads";
import type { Lead } from "@/types/lead";
import { MANUAL_SOURCES } from "@/lib/lead-sources";
import { IS_MOCK } from "@/lib/data-source";
import { errorMessage } from "@/lib/api/client";
import { newCandidateSchema, type NewCandidate } from "@/types/recruitment";
import { CandidateBoard } from "@/components/patterns/candidate-board";
import { PermissionGate } from "@/components/patterns/permission-gate";

/**
 * FR-R-01 / FR-R-04 / FR-R-09 — the candidate list.
 *
 * FR-R-01: a candidate is created with name, contact, source, date and owner,
 * and owner defaults to whoever is creating it rather than an empty select
 * nobody fills in. FR-R-04: filtered by status, owner, source and campaign —
 * the four questions a recruiter actually asks. FR-R-09 is enforced at the
 * endpoint, not here: candidate data is personal data about people who have not
 * been hired, so the route guard and the API both refuse without the
 * recruitment permission.
 */
function RekrutteringKandidaterPage() {
  const now = new Date();
  const stages = useStages();
  const candidates = useCandidates();
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("alle");
  const [source, setSource] = React.useState("alle");
  const [campaign, setCampaign] = React.useState("alle");
  const [owner, setOwner] = React.useState("alle");
  // C4 (client 10.11): candidates I registered or handed on stay on my board, greyed; this hides them.
  const [showFollowed, setShowFollowed] = React.useState(true);
  const [createOpen, setCreateOpen] = React.useState(false);

  const all = React.useMemo(() => candidates.data ?? [], [candidates.data]);
  const stageOptions = stages.data ?? [];
  const sources = React.useMemo(() => Array.from(new Set(all.map((c) => c.source))), [all]);
  const campaigns = React.useMemo(() => Array.from(new Set(all.map((c) => c.campaign))), [all]);
  const owners = React.useMemo(() => Array.from(new Set(all.map((c) => c.owner))), [all]);
  // A sales leader registers people too (candidates.create); a recruiter or admin has candidates.write.
  const mayCreate = useHasPermission("candidates.create");
  // «Ny kandidat» is its own switch (candidates.create), as on the server.
  const canCreate = IS_MOCK || mayCreate;
  // New leads not yet sent on sit at the top of «Ny» until someone takes them: a sales
  // leader's (leads.board) and, since C3 (client 10.11), a recruiter's own (leads.write).
  const isLeader = useHasPermission("leads.board");
  const mayWrite = useHasPermission("leads.write");
  const mayBoard = isLeader || mayWrite;
  const boardLeads = useBoardLeads(mayBoard && !IS_MOCK);
  const [openLead, setOpenLead] = React.useState<Lead | null>(null);
  const shownLeads = (boardLeads.data ?? []).filter((l) =>
    !query.trim() || l.name.toLowerCase().includes(query.trim().toLowerCase()));
  // The dialog's options come from the API: on an empty board the lists built from existing
  // candidates were empty, and nobody could register the first one.
  const meta = useNewCandidateMeta(createOpen && !IS_MOCK);
  // R1 (client 09.11): «Ny kandidat» offers the 7 manual sources, «Stand» preselected.
  const createSources = (meta.data?.sources?.length ? meta.data.sources : MANUAL_SOURCES).map((c) => c.name);

  const followedCount = all.filter((c) => c.follow).length;
  const filtered = all.filter((c) => {
    if (!showFollowed && c.follow) return false;
    if (status !== "alle" && c.stageId !== status) return false;
    if (source !== "alle" && c.source !== source) return false;
    if (campaign !== "alle" && c.campaign !== campaign) return false;
    if (owner !== "alle" && c.owner !== owner) return false;
    if (query.trim() && !c.name.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return true;
  });

  const activeFilterCount = [status, source, campaign, owner].filter((v) => v !== "alle").length + (query.trim() ? 1 : 0);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Kandidater"
        description={`${filtered.length} av ${all.length} kandidater`}
        source="Rekrutteringslogg"
        lastUpdated={now}
        actions={canCreate ? (
          <Button size="sm" className="gap-1.5" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" /> Ny kandidat
          </Button>
        ) : undefined}
      />

      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Søk etter kandidat"
            placeholder="Søk etter navn…"
            className="pl-9 max-sm:h-10"
          />
        </div>

        {/* Phone: two filters per row, full cell width, instead of four ragged rows. */}
        <div className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-44 max-sm:w-full"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="alle">Alle statuser</SelectItem>
              {stageOptions.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={owner} onValueChange={setOwner}>
            <SelectTrigger className="w-44 max-sm:w-full"><SelectValue placeholder="Eier" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="alle">Alle eiere</SelectItem>
              {owners.map((o) => (
                <SelectItem key={o} value={o}>{o}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={source} onValueChange={setSource}>
            <SelectTrigger className="w-48 max-sm:w-full"><SelectValue placeholder="Kilde" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="alle">Alle kilder</SelectItem>
              {sources.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={campaign} onValueChange={setCampaign}>
            <SelectTrigger className="w-52 max-sm:w-full"><SelectValue placeholder="Kampanje" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="alle">Alle kampanjer</SelectItem>
              {campaigns.map((c) => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {followedCount > 0 && (
            <label className="flex h-9 items-center gap-2 text-sm">
              <Checkbox checked={showFollowed} onCheckedChange={(v) => setShowFollowed(Boolean(v))} />
              Vis overførte ({followedCount})
            </label>
          )}
          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => {
                setStatus("alle");
                setSource("alle");
                setCampaign("alle");
                setOwner("alle");
                setQuery("");
              }}
            >
              Nullstill filtre ({activeFilterCount})
            </Button>
          )}
        </div>
      </div>

      <QueryBoundary
        query={stages}
        skeleton={<Skeleton className="h-40 rounded-lg" />}
        isEmpty={(d) => d.length === 0}
        emptyTitle="Ingen steg er definert"
      >
        {(stageList) => (
          <QueryBoundary
            query={candidates}
            skeleton={<Skeleton className="h-40 rounded-lg" />}
            isEmpty={() => filtered.length === 0 && shownLeads.length === 0}
            emptyTitle="Ingen kandidater matcher filtrene"
            emptyDescription="Prøv å justere eller nullstille filtrene."
          >
            {() => <CandidateBoard stages={stageList} candidates={filtered} newLeads={shownLeads} onOpenLead={setOpenLead} />}
          </QueryBoundary>
        )}
      </QueryBoundary>

      <NewCandidateDialog open={createOpen} onOpenChange={setCreateOpen} sources={createSources} />
      <LeadDialog lead={openLead} onClose={() => setOpenLead(null)} />
    </div>
  );
}

type FieldErrors = Partial<Record<keyof NewCandidate, string>>;

function NewCandidateDialog({
  open,
  onOpenChange,
  sources,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: string[];
}) {
  // Dana 25.11: an admin registering someone is «Rekruttert av» but not the owner.
  const isAdmin = useHasPermission("candidates_master.read");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ny kandidat</DialogTitle>
          <DialogDescription>
            Navn, kontakt, kilde og dato registreres.{" "}
            {isAdmin ? "Du står som «Rekruttert av»; rekrutterer velges etterpå med «Tildel»." : "Eier settes til deg."}
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so the form starts blank on every opening. */}
        <NewCandidateForm sources={sources} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function NewCandidateForm({
  sources,
  onClose,
}: {
  sources: string[];
  onClose: () => void;
}) {
  const create = useCreateCandidate();
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const preferred = (list: string[]) => list.find((s) => s.toLowerCase() === "stand") ?? list[0] ?? "";
  const [source, setSource] = React.useState(preferred(sources));
  // The options can arrive after the dialog opened; fill the empty select when they do.
  React.useEffect(() => {
    if (!source && sources.length) setSource(preferred(sources));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, source]);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [failed, setFailed] = React.useState<string | null>(null);

  function submit() {
    setFailed(null);
    const parsed = newCandidateSchema.safeParse({
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      source,
    });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof NewCandidate | undefined;
        if (key && !next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: () => onClose(),
      onError: (err) => setFailed(errorMessage(err)),
    });
  }

  return (
    <>
      <div className="space-y-4">
        {failed && (
          <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{failed}</p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="c-name">Navn</Label>
          <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Fornavn Etternavn" autoFocus />
          {errors.name && <p className="text-xs text-danger">{errors.name}</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="c-phone">Telefon</Label>
            <Input id="c-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+47…" />
            {errors.phone && <p className="text-xs text-danger">{errors.phone}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-email">E-post</Label>
            <Input id="c-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="navn@epost.no" />
            {errors.email && <p className="text-xs text-danger">{errors.email}</p>}
          </div>
        </div>
        {/* No campaign here (client 2026-11-05): a lead is not tied to a campaign. */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Kilde</Label>
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {sources.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.source && <p className="text-xs text-danger">{errors.source}</p>}
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>Avbryt</Button>
        <Button disabled={create.isPending} onClick={submit}>
          {create.isPending ? "Lagrer…" : "Opprett kandidat"}
        </Button>
      </DialogFooter>
    </>
  );
}

const leadDateFmt = new Intl.DateTimeFormat("nb-NO", { dateStyle: "medium", timeStyle: "short" });

/** A new lead opened from «Ny»: who it is, where it came from, and «Ta denne». */
function LeadDialog({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const take = useTakeLead();
  const router = useRouter();
  // A leader who takes a lead is also the interview leader; a recruiter is not (C3, 10.11).
  const isLeader = useHasPermission("leads.board");
  const bookOwn = useHasPermission("booking.own");
  const bookAny = useHasPermission("booking.write");
  const mayBook = bookOwn || bookAny;
  const [failed, setFailed] = React.useState<string | null>(null);
  React.useEffect(() => { setFailed(null); take.reset(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [lead?.id]);
  if (!lead) return null;
  const rows: [string, React.ReactNode][] = [
    ["Telefon", lead.phone ? <a className="underline-offset-2 hover:underline" href={`tel:${lead.phone}`}>{lead.phone}</a> : "—"],
    ["E-post", lead.email ? <a className="underline-offset-2 hover:underline" href={`mailto:${lead.email}`}>{lead.email}</a> : "—"],
    ["Kanal", lead.channel || "—"],
    ["Kampanje", lead.campaign || "—"],
    ["Mottatt", leadDateFmt.format(new Date(lead.receivedAt))],
    ["Tildelt", lead.assignedTo ?? "Ingen ennå"],
  ];
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{lead.name}</DialogTitle>
          <DialogDescription>
            {isLeader
              ? "Ny lead, ikke tatt ennå. Tar du den, blir den din kandidat, og du er lederen intervjuet bookes med."
              : "Ny lead, ikke tatt ennå. Tar du den, blir den din kandidat på tavlen."}
          </DialogDescription>
        </DialogHeader>
        {lead.previous && (
          <p className={`rounded-md border px-3 py-2 text-sm ${lead.previous.active
            ? "border-danger/30 bg-danger/10 text-danger" : "border-warning/40 bg-warning/10 text-warning-on-tint"}`}>
            {lead.previous.active
              ? `Personen er allerede kandidat (${lead.previous.label}). En aktiv prosess kan ikke tas over herfra.`
              : `Personen har søkt før (${lead.previous.label.toLowerCase()}${lead.previous.at ? `, ${leadDateFmt.format(new Date(lead.previous.at))}` : ""}). Tar du den, åpnes den samme kandidaten igjen i «Kvalifisert», med historikken fra forrige gang.`}
          </p>
        )}
        {failed && (
          <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{failed}</p>
        )}
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 truncate">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Lukk</Button>
          {mayBook && (
            <Button variant="outline" disabled={take.isPending} onClick={() => {
              setFailed(null);
              take.mutate(lead.id, {
                onSuccess: (r) => { onClose(); router.push(`/rekruttering/intervjuer?kandidat=${r.candidateId}`); },
                onError: (err) => setFailed(errorMessage(err)),
              });
            }}>
              Ta og book intervju
            </Button>
          )}
          <Button disabled={take.isPending} onClick={() => {
            setFailed(null);
            take.mutate(lead.id, { onSuccess: () => onClose(), onError: (err) => setFailed(errorMessage(err)) });
          }}>
            {take.isPending ? "Tar…" : "Ta denne"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


/** Its own gate: the section admits anyone with any page in it (role-shell). */
export default function RekrutteringKandidater() {
  return (
    <PermissionGate permission="recruitment.view">
      <RekrutteringKandidaterPage />
    </PermissionGate>
  );
}
