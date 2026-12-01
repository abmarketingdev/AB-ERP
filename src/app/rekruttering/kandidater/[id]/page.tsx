"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import { motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Mail, Phone, FileText, ClipboardCheck, UserMinus, UserCheck, ShieldOff } from "lucide-react";
import { BOOKABLE_FROM, CandidateBookingButton, CandidateKommerIkke, bookingModeFor } from "@/components/booking/candidate-booking";
import { CandidateInterviewBox } from "@/components/booking/candidate-interview-box";
import { PageHeader } from "@/components/patterns/page-header";
import { Mascot } from "@/components/patterns/mascot";
import { QueryBoundary } from "@/components/patterns/query-boundary";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  useAdvanceStage,
  useHireCandidate,
  useCandidate,
  useStages,
  useMinimiseCandidate,
  useSetEmailEnabled,
} from "@/lib/api/recruitment";
import { errorMessage } from "@/lib/api/client";
import type { Candidate, CandidateHistoryEntry, RecruitmentStage } from "@/types/recruitment";
import { STAGE_BADGE, CONTRACT_LABEL, CONTRACT_BADGE, TERMINAL_STAGE_IDS } from "@/lib/recruitment";
import { AdvanceStageDialog } from "@/components/patterns/advance-stage-dialog";
import { ApprovalSubmitDialog } from "@/components/patterns/approval-submit-dialog";
import { useAccess } from "@/lib/use-access";
import { CandidateTags } from "@/components/patterns/candidate-tags";
import { CandidateNotes } from "@/components/patterns/candidate-notes";
import { CandidateMessages } from "@/components/patterns/candidate-messages";
import { ChannelMark, channelOf } from "@/components/patterns/channel-mark";
import { formatPhone } from "@/lib/format";
import { showDate } from "@/lib/show-date";
import { PermissionGate } from "@/components/patterns/permission-gate";
import { CandidateApplications, ReferredBy } from "@/components/patterns/application-details";

const RETENTION_MONTHS_UI = 6;

function RetentionPanel({
  closure,
  pending,
  onMinimise,
}: {
  closure: NonNullable<Candidate["closure"]>;
  pending: boolean;
  onMinimise: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[14px] text-foreground">
            <ShieldOff className="size-4 text-muted-foreground" aria-hidden />
            Prosessen er avsluttet
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            {closure.endedAt} · tilgang fjernet {closure.accessRevokedAt}
          </p>
          <p className="mt-1.5 text-[12.5px] text-muted-foreground">{closure.reason}</p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wide ${
            closure.minimised
              ? "border-border text-muted-foreground"
              : "border-warning/35 bg-warning/10 text-warning"
          }`}
        >
          {closure.minimised ? "Opplysninger slettet" : `Oppbevares til ${closure.retentionUntil}`}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-x-8 gap-y-4 border-t border-border px-5 py-4 sm:grid-cols-2">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.09em] text-muted-foreground">
            {closure.minimised ? "Beholdt" : "Beholdes"}
          </p>
          <ul className="mt-1.5 flex flex-col gap-1">
            {closure.retained.map((r) => (
              <li key={r} className="text-[12.5px] text-foreground">
                {r}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.09em] text-muted-foreground">
            {closure.minimised ? "Slettet" : `Slettes ${closure.retentionUntil}`}
          </p>
          <ul className="mt-1.5 flex flex-col gap-1">
            {closure.removed.map((r) => (
              <li
                key={r}
                className={`text-[12.5px] ${closure.minimised ? "text-muted-foreground line-through" : "text-foreground"}`}
              >
                {r}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <p className="border-t border-border px-5 py-3 text-[12.5px] text-muted-foreground">
        {closure.basis}
      </p>

      {!closure.minimised && (
        <div className="border-t border-border px-5 py-3.5">
          <Button size="sm" variant="outline" disabled={pending} onClick={onMinimise}>
            {pending ? "Sletter…" : "Slett opplysningene nå"}
          </Button>
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            Normalt skjer dette automatisk {closure.retentionUntil}. Sletting kan ikke angres og
            logges i revisjonsloggen.
          </p>
        </div>
      )}
    </section>
  );
}

/** Steps a process can be ended from by hand (the server's LIVE_RECRUITER_STAGES). After
 *  «Til godkjenning» it ends through Ole's decision or onboarding instead. */
/** The picker's own value for «book intervju»: not a stage, a hand-off to the booking page. */
const BOOK = "__book";
const CLOSABLE = ["ny", "kontaktet", "kvalifisert", "intervju-booket", "intervjuet"];
/** R4b: steps that may go to «Til godkjenning» without an interview (server APPROVAL_FROM minus Intervjuet). */
const EARLY_APPROVAL = ["ny", "kontaktet", "kvalifisert"];

function CandidateDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const stages = useStages();
  const candidate = useCandidate(params.id);
  const advance = useAdvanceStage();
  const minimise = useMinimiseCandidate();
  // C6 (client 10.11): «E-post til kandidaten» — off = the system sends this person nothing.
  const setEmail = useSetEmailEnabled();
  const [advanceOpen, setAdvanceOpen] = React.useState(false);
  const [closing, setClosing] = React.useState(false);
  const [hiring, setHiring] = React.useState(false);
  const hire = useHireCandidate();
  // GODK-01: the leader sends an interviewed candidate to Ole from here (and from the board's link).
  const [approvalOpen, setApprovalOpen] = React.useState(false);
  const access = useAccess();
  const canHire = access.can("candidates_master.read");   // Dana 01.12: «Marker som ansatt», superuser
  const maySubmitAny = access.can("approval.submit");
  // «Intervju booket» is only ever set by a real booking (requires: booking), so the next
  // step from Kvalifisert is the booking page, with this candidate preselected. A sales
  // leader books his own candidates (booking.own); this page only shows him his own.
  const mayBookAny = access.can("booking.write") || access.can("booking.own");
  // Moving a candidate between steps and closing the process are candidates.write.
  const mayMoveAny = access.can("candidates.write");
  const [failed, setFailed] = React.useState<string | null>(null);

  // The picker chooses the stage; the shared AdvanceStageDialog captures what that
  // stage needs (reason codes, automatic rejection) — the same form the board uses.
  const [picked, setPicked] = React.useState<string | null>(null);
  function advanceTo(nextStageId: string) {
    setFailed(null);
    setAdvanceOpen(false);
    setPicked(nextStageId);
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <Button variant="ghost" size="sm" className="w-fit gap-1.5 text-muted-foreground" onClick={() => router.push("/rekruttering/kandidater")}>
        <ArrowLeft className="size-4" /> Tilbake til kandidater
      </Button>

      <QueryBoundary
        query={stages}
        skeleton={<Skeleton className="h-64 rounded-lg" />}
        isEmpty={(d) => d.length === 0}
        emptyTitle="Ingen steg er definert"
      >
        {(stageList) => (
          <QueryBoundary query={candidate} skeleton={<Skeleton className="h-64 rounded-lg" />}>
            {(c) => {
              // C4 (client 10.11): a follower (registered it, or handed it on) reads and writes
              // notes, nothing else — the server refuses too; this just hides the buttons.
              const editable = c.canEdit !== false;
              const canMove = mayMoveAny && editable;
              const canBook = mayBookAny && editable;
              const canSubmitApproval = maySubmitAny && editable;
              const stage = stageList.find((s) => s.id === c.stageId);
              const currentIndex = stageList.findIndex((s) => s.id === c.stageId);
              const pipelineStages = stageList.filter((s) => !s.terminal);
              const isTerminal = !!stage?.terminal;

              return (
                <div className="flex flex-1 flex-col gap-6">
                  <PageHeader
                    title={c.name}
                    description={
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <ChannelMark channel={channelOf(c.source)} />
                        {[c.source, c.campaign, c.appliedDate && `Søkte ${showDate(c.appliedDate)}`].filter(Boolean).join(" · ")}
                      </span>
                    }
                    source="Rekrutteringslogg"
                    actions={
                      !isTerminal ? (
                        <div className="flex flex-wrap gap-2">
                          {c.stageId === "intervjuet" && canSubmitApproval ? (
                            <Button size="sm" className="gap-1.5" onClick={() => setApprovalOpen(true)}>
                              <ClipboardCheck className="size-4" aria-hidden /> Send til godkjenning
                            </Button>
                          ) : (bookingModeFor(c.stageId) && canBook) ? (
                            <>
                              {/* R2: book (or re-book) in place, from the card itself. */}
                              <CandidateBookingButton candidateId={c.id} stageId={c.stageId} />
                              {canMove && BOOKABLE_FROM.includes(c.stageId) && (
                                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setAdvanceOpen(true)}>
                                  Flytt til neste steg <ArrowRight className="size-4" />
                                </Button>
                              )}
                            </>
                          ) : canMove ? (
                            <Button size="sm" className="gap-1.5" onClick={() => setAdvanceOpen(true)}>
                              Flytt til neste steg <ArrowRight className="size-4" />
                            </Button>
                          ) : null}
                          {/* R4b (client 09.11): straight to approval from Ny/Kontaktet/Kvalifisert, no interview needed. */}
                          {EARLY_APPROVAL.includes(c.stageId) && canSubmitApproval && (
                            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setApprovalOpen(true)}>
                              <ClipboardCheck className="size-4" aria-hidden /> Send til godkjenning
                            </Button>
                          )}
                          {/* R6: the candidate has said they will not come. */}
                          {c.stageId === "intervju-booket" && editable && <CandidateKommerIkke candidateId={c.id} candidateName={c.name} />}
                          {canMove && CLOSABLE.includes(c.stageId) && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1.5"
                              onClick={() => setClosing(true)}
                            >
                              <UserMinus className="size-3.5" aria-hidden />
                              Avslutt prosessen
                            </Button>
                          )}
                          {/* Dana 01.12: hired outside the flow (HR sent the contract by hand) — a superuser
                              marks the person employed here, without approval or a new contract. */}
                          {canHire && c.stageId !== "ansatt" && c.stageId !== "onboarding" && (
                            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setHiring(true)}>
                              <UserCheck className="size-3.5" aria-hidden />
                              Marker som ansatt
                            </Button>
                          )}
                        </div>
                      ) : undefined
                    }
                  />

                  {c.follow && (
                    <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                      {c.follow.kind === "registered"
                        ? <>Du registrerte denne kandidaten; <span className="text-foreground">{c.follow.owner || "en kollega"}</span> eier den nå. Du kan følge med og skrive notater, men ikke endre.</>
                        : <>Du overførte denne kandidaten til <span className="text-foreground">{c.follow.owner || "en kollega"}</span>. Du kan følge med og skrive notater, men ikke endre.</>}
                    </p>
                  )}

                  {hiring && (
                    <Card className="border-success/40">
                      <CardContent className="flex flex-col gap-3 py-4">
                        <p className="text-sm font-medium">Markere {c.name} som ansatt?</p>
                        <p className="text-[13px] text-muted-foreground">
                          Brukes når ansettelsen er gjort utenom systemet (HR har sendt kontrakten selv). Ingen godkjenning,
                          ingen ny kontrakt og ingen e-post. Finnes det allerede en brukerkonto på samme e-post, kobles den.
                          «Rekruttert av» blir eieren hvis feltet er tomt.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" disabled={hire.isPending}
                            onClick={() => hire.mutate({ id: c.id }, { onSuccess: () => setHiring(false) })}>
                            {hire.isPending ? "Lagrer …" : "Ja, marker som ansatt"}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setHiring(false)}>Avbryt</Button>
                        </div>
                        {hire.isError && <p role="alert" className="text-sm text-danger">{errorMessage(hire.error)}</p>}
                      </CardContent>
                    </Card>
                  )}

                  {/* FR-R-10 — closing the process, and what it does to the data. */}
                  {closing && !c.closure && (
                    <Card className="border-warning/40">
                      <CardContent className="flex flex-col gap-3 py-4">
                        <p className="text-sm font-medium">Avslutte prosessen for {c.name}?</p>
                        <p className="text-[13px] text-muted-foreground">
                          Velg hvordan den endte. Neste steg spør om årsak, og ved avslag kan kandidaten få beskjed.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="outline" onClick={() => { setClosing(false); advanceTo("avvist"); }}>
                            Avvis kandidaten
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setClosing(false); advanceTo("trukket"); }}>
                            Kandidaten trakk seg
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setClosing(false)}>Avbryt</Button>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {c.closure && (
                    <RetentionPanel
                      closure={c.closure}
                      pending={minimise.isPending}
                      onMinimise={() => minimise.mutate({ id: c.id })}
                    />
                  )}

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <Card className="lg:col-span-2">
                      <CardContent className="space-y-4 py-5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge className={STAGE_BADGE[c.stageId]}>{stage?.label}</Badge>
                          <Badge className={CONTRACT_BADGE[c.contract]} variant="secondary">
                            <FileText className="mr-1 size-3" /> Kontrakt: {CONTRACT_LABEL[c.contract]}
                          </Badge>
                          {c.nextActivity?.overdue && <Badge className="bg-danger/10 text-danger">Oppfølging forsinket</Badge>}
                          {/* Client 16.11: who referred them, straight under the status. */}
                          {(() => { const by = [...(c.applications ?? [])].reverse().find((a) => a.referredBy)?.referredBy;
                            return by ? <Badge variant="outline" className="gap-1 font-normal"><ReferredBy name={by} /></Badge> : null; })()}
                        </div>

                        {!isTerminal && (
                          <div>
                            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                              <span>Steg {currentIndex + 1} av {pipelineStages.length}</span>
                              <span>{stage?.label}</span>
                            </div>
                            <div className="flex gap-1">
                              {pipelineStages.map((s, i) => (
                                <motion.div
                                  key={s.id}
                                  className="h-1.5 flex-1 rounded-full"
                                  initial={{ opacity: 0.4 }}
                                  animate={{ opacity: 1 }}
                                  style={{ background: i <= currentIndex ? "var(--ab-accent-9)" : "var(--muted)" }}
                                />
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
                          {c.phone && <span className="flex items-center gap-1.5"><Phone className="size-3.5" /> {formatPhone(c.phone)}</span>}
                          {c.email && <span className="flex min-w-0 items-center gap-1.5"><Mail className="size-3.5 shrink-0" /> <span className="truncate">{c.email}</span></span>}
                          {/* Dana 01.12: Eier = who registered / first took the person; Rekrutterer = who handles them now. */}
                          <span>Eier: <span className="text-foreground">{c.eier ?? "—"}</span></span>
                          <span>Rekrutterer: <span className="text-foreground">{c.owner || "—"}</span></span>
                          {canMove ? (
                            <label className="flex items-center gap-2">
                              <Switch checked={c.emailEnabled} disabled={setEmail.isPending} aria-label="E-post til kandidaten"
                                onCheckedChange={(v) => setEmail.mutate({ id: c.id, emailEnabled: v })} />
                              <span>E-post til kandidaten{c.emailEnabled ? "" : ": av"}</span>
                            </label>
                          ) : !c.emailEnabled ? (
                            <Badge className="bg-warning/10 text-warning-on-tint">E-post av</Badge>
                          ) : null}
                        </div>
                        {!c.emailEnabled && (
                          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-on-tint">
                            E-post er slått av for denne kandidaten: bekreftelser, påminnelser og avslag sendes ikke til kandidaten. Meldinger til leder og rekrutterer går som før.
                          </p>
                        )}

                        {c.nextActivity ? (
                          <div className={`rounded-md px-3 py-2 text-sm ${c.nextActivity.overdue ? "bg-danger/10 text-danger" : "bg-[var(--ab-accent-3)]/40 text-[var(--ab-accent-12)]"}`}>
                            Neste aktivitet: {c.nextActivity.label} — frist {c.nextActivity.date}
                          </div>
                        ) : (
                          <div className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">Ingen planlagt neste aktivitet.</div>
                        )}
                      </CardContent>
                    </Card>

                    {/* C2 (client 10.11): the right box shows the interview; onboarding joins it once hired. */}
                    <div className="flex flex-col gap-4">
                      <CandidateInterviewBox candidateId={c.id} stageId={c.stageId} readOnly={!editable} />
                      {(stage?.terminal === "hired" || c.onboarding.length > 0) && <OnboardingCard candidate={c} stage={stage} />}
                    </div>
                  </div>

                  <CandidateApplications applications={c.applications ?? []} />

                  {editable && <CandidateTags candidate={c} />}

                  <CandidateNotes candidate={c} />

                  {/* R8: everything the system sent the candidate. */}
                  <CandidateMessages candidateId={c.id} />

                  <HistoryTimeline history={c.history} />

                  {/* C4 (client 10.11): every handover, newest first. */}
                  <TransfersLog transfers={c.transfers ?? []} />

                  <StagePickerDialog
                    open={advanceOpen}
                    onOpenChange={setAdvanceOpen}
                    stages={stageList}
                    currentStageId={c.stageId}
                    pending={advance.isPending}
                    error={failed}
                    onAdvance={advanceTo}
                    bookHref={canBook && BOOKABLE_FROM.includes(c.stageId) ? `/rekruttering/intervjuer?kandidat=${c.id}` : null}
                  />
                  <AdvanceStageDialog
                    candidate={picked ? c : null}
                    stage={stageList.find((st) => st.id === picked) ?? null}
                    onClose={() => setPicked(null)}
                  />
                  {canSubmitApproval && (
                    <ApprovalSubmitDialog candidateId={c.id} open={approvalOpen} onOpenChange={setApprovalOpen} />
                  )}
                </div>
              );
            }}
          </QueryBoundary>
        )}
      </QueryBoundary>
    </div>
  );
}

function OnboardingCard({ candidate, stage }: { candidate: Candidate; stage: RecruitmentStage | undefined }) {
  // Onboarding has no write endpoint yet, so ticking a box is presentation only.
  const [checked, setChecked] = React.useState<Record<string, boolean>>({});
  const isHired = stage?.terminal === "hired" || candidate.onboarding.length > 0;

  if (!isHired) {
    return (
      <Card>
        <CardContent className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
          <ClipboardCheck className="size-6 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">Onboarding-sjekkliste vises når kandidaten er ansatt.</p>
        </CardContent>
      </Card>
    );
  }

  const tasks = candidate.onboarding.map((t) => ({ ...t, done: checked[t.id] ?? t.done }));
  const done = tasks.filter((t) => t.done).length;
  const total = tasks.length;

  function toggle(id: string, next: boolean) {
    setChecked((prev) => ({ ...prev, [id]: next }));
  }

  return (
    <Card>
      <CardContent className="space-y-3 py-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {/*
             * Someone was hired. It is the one unambiguously good event in this
             * product that costs nobody anything — no ranking, no shortfall,
             * nobody being measured — so it is the right place for the pack's
             * "team og mål" pose. It plays once and stops.
             */}
            <Mascot state="win-small" pose="teamwork" size={56} />
            <p className="text-sm font-medium text-foreground">Onboarding</p>
          </div>
          <span className="text-xs text-muted-foreground">{done} / {total}</span>
        </div>
        <Progress value={total ? (done / total) * 100 : 0} />
        <div className="space-y-2 pt-1">
          {tasks.map((task) => (
            <label key={task.id} className="flex cursor-pointer items-start gap-2.5 text-sm">
              <Checkbox checked={task.done} onCheckedChange={() => toggle(task.id, !task.done)} className="mt-0.5" />
              <span className={task.done ? "text-muted-foreground line-through" : "text-foreground"}>{task.task}</span>
            </label>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

const transferFmt = new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function TransfersLog({ transfers }: { transfers: NonNullable<Candidate["transfers"]> }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-foreground">Overføringer</h2>
      <p className="-mt-2 text-xs text-muted-foreground">Hvem som har hatt kandidaten, og hvem som ga den videre. De som har gitt den fra seg, følger den fortsatt.</p>
      {transfers.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ingen overføringer.</p>
      ) : (
        <Card>
          <ul className="divide-y divide-border text-sm">
            {transfers.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{transferFmt.format(new Date(t.at))}</span>
                <span>
                  <span className={t.from ? "text-foreground" : "text-muted-foreground"}>{t.from || "Ingen"}</span>
                  <span className="text-muted-foreground"> → </span>
                  <span className="text-foreground">{t.to || "Ingen"}</span>
                </span>
                <span className="text-xs text-muted-foreground">{t.label}{t.lead ? " (som lead)" : ""} · av {t.actor}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function HistoryTimeline({ history }: { history: CandidateHistoryEntry[] }) {
  const ordered = [...history].reverse();
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-foreground">Historikk</h2>
      <p className="-mt-2 text-xs text-muted-foreground">Append-only — tidligere oppføringer kan ikke redigeres eller slettes.</p>
      <ol className="relative flex flex-col gap-4 border-l border-border pl-5">
        {ordered.map((entry, i) => (
          <motion.li
            key={entry.id}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.03, duration: 0.25 }}
            className="relative"
          >
            <span className="absolute -left-[26px] top-1 size-2.5 rounded-full border-2 border-background bg-[var(--ab-accent-9)]" />
            <p className="text-xs text-muted-foreground">{[showDate(entry.at, true), entry.actor].filter(Boolean).join(" · ")}</p>
            <p className="mt-0.5 text-sm text-foreground">{entry.detail}</p>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

function StagePickerDialog({
  open,
  onOpenChange,
  stages,
  currentStageId,
  pending,
  error,
  onAdvance,
  bookHref,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stages: RecruitmentStage[];
  currentStageId: string;
  pending: boolean;
  error: string | null;
  onAdvance: (stageId: string) => void;
  /** Where «Intervju booket — book intervju» goes, when this person may book from here. */
  bookHref?: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Flytt til neste steg</DialogTitle>
          <DialogDescription>Stegets minimumsinformasjon registreres og legges til i historikken — ingenting overskrives.</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so the step and its fields start clean each time. */}
        <AdvanceStageForm
          stages={stages}
          currentStageId={currentStageId}
          pending={pending}
          error={error}
          onAdvance={onAdvance}
          bookHref={bookHref ?? null}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function AdvanceStageForm({
  stages,
  currentStageId,
  pending,
  error,
  onAdvance,
  bookHref,
  onClose,
}: {
  stages: RecruitmentStage[];
  currentStageId: string;
  pending: boolean;
  error: string | null;
  onAdvance: (stageId: string) => void;
  bookHref: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  /*
   * GODK-03 — only the moves the SERVER allows a recruiter (manualTargets). Booking
   * and approval are their own flows, named here instead of offered as options, so
   * the approval gate cannot be stepped around from this page either.
   */
  const current = stages.find((s) => s.id === currentStageId);
  const currentIdx = stages.findIndex((s) => s.id === currentStageId);
  const allowed = current?.manualTargets
    ?? stages.filter((s, i) => i !== currentIdx && (i === currentIdx + 1 || TERMINAL_STAGE_IDS.includes(s.id))).map((s) => s.id);
  const options = stages.filter((s) => allowed.includes(s.id));
  // Start on the next step FORWARD (it used to start on the first in the list, e.g. «Ny» from
  // «Kontaktet» — backwards). Where no ordinary step is next, booking is.
  const forward = options.find((s) => stages.findIndex((x) => x.id === s.id) > currentIdx
    && !TERMINAL_STAGE_IDS.includes(s.id));
  const [target, setTarget] = React.useState(forward?.id ?? (bookHref ? BOOK : options[0]?.id ?? ""));

  return (
    <>
      <div className="space-y-4">
        {error && (
          <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}
        <div className="space-y-1.5">
          <Label>Nytt steg</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {options.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>
              ))}
              {bookHref && <SelectItem value={BOOK}>Intervju booket: book intervju</SelectItem>}
            </SelectContent>
          </Select>
        </div>

        {target === BOOK && (
          <p className="text-xs text-muted-foreground">Åpner bookingen med kandidaten valgt. Steget blir «Intervju booket» når intervjuet er booket.</p>
        )}
        {["intervjuet", ...EARLY_APPROVAL].includes(currentStageId) && (
          <p className="text-xs text-muted-foreground">«Til godkjenning» sendes med godkjenningsskjemaet («Send til godkjenning»).</p>
        )}
        {options.length === 0 && (
          <p className="text-sm text-muted-foreground">Ingen flytting er tilgjengelig herfra — neste steg skjer i booking, godkjenning eller onboarding.</p>
        )}
      </div>

      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>Avbryt</Button>
        <Button disabled={!target || pending} className="gap-1.5"
          onClick={() => { if (target === BOOK && bookHref) { onClose(); router.push(bookHref); } else onAdvance(target); }}>
          <Check className="size-4" /> Fortsett
        </Button>
      </DialogFooter>
    </>
  );
}


/** Its own gate: the section admits anyone with any page in it (role-shell). */
export default function CandidateDetail() {
  return (
    <PermissionGate permission="recruitment.view">
      <CandidateDetailPage />
    </PermissionGate>
  );
}
