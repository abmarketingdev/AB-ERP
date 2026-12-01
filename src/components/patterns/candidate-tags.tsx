"use client";

import * as React from "react";
import { Tag } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/patterns/date-picker";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAssignCandidate, useCandidateReasons, useCreditOptions, useSetCandidateCredit, useSetCandidateTags, useTransferTargets } from "@/lib/api/recruitment";
import { useAccess } from "@/lib/use-access";
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet";
import { CalendarWeek } from "@/components/booking/calendar-week";
import { errorMessage } from "@/lib/api/client";
import type { Candidate } from "@/types/recruitment";

/**
 * LEAD-09 — hand the candidate to a colleague. Lives on the candidate, not in the
 * inbox: a sent lead's owner is the candidate's owner, and changing it here keeps the
 * whole person (inbox row, pipeline card, interviews) with one recruiter. Rendered only
 * for users with `candidates.write`; everyone else sees the name.
 */
const NO_OWNER = "__ingen__";

function OwnerPicker({ candidate }: { candidate: Candidate }) {
  // Sales leaders and recruiters alike (client 2026-10-29): given to a sales leader, he becomes
  // the interview leader too; given to a recruiter, the leader stays.
  const targets = useTransferTargets(true);
  const assign = useAssignCandidate();
  // Dana 25.11: an admin can also clear the owner («Ingen») — the candidate then waits for «Tildel».
  const canClear = useAccess().can("candidates_master.read");
  const people = (targets.data ?? []).map((t) => ({ id: t.id, name: `${t.name}${t.role === "leder" ? " (leder)" : ""}`, role: t.role, plain: t.name }));
  const current = candidate.recruiterId ?? "";
  // The current owner (oneself, or an admin who sent the lead on) is not in the list; keep
  // it as the selected value so the control never shows a blank for a real owner.
  const options = current && !people.some((r) => r.id === current)
    ? [{ id: current, name: candidate.owner || "—", role: "rekrutterer" as const, plain: candidate.owner || "—" }, ...people]
    : people;
  // Handing to a sales leader (client 2026-11-02): first show that leader's week, so the
  // person handing over can see whether the leader has room. Nothing is booked here — the
  // interview time is picked by a person afterwards («Book intervju»).
  const [leaderTarget, setLeaderTarget] = React.useState<{ id: string; name: string } | null>(null);
  function choose(to: string) {
    if (!to || to === current) return;
    if (to === NO_OWNER) { if (current) assign.mutate({ id: candidate.id, assignTo: null }); return; }
    const t = options.find((o) => o.id === to);
    if (t?.role === "leder") setLeaderTarget({ id: t.id, name: t.plain });
    else assign.mutate({ id: candidate.id, assignTo: to });
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">Rekrutterer:</span>
      <Select value={current} disabled={assign.isPending || targets.isPending} onValueChange={choose}>
        <SelectTrigger size="sm" className="h-8 w-[14rem]" aria-label="Bytt rekrutterer">
          <SelectValue placeholder={candidate.owner || (current ? "Velg rekrutterer" : "Ingen")} />
        </SelectTrigger>
        <SelectContent>
          {canClear && <SelectItem value={NO_OWNER}>Ingen</SelectItem>}
          {options.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
        </SelectContent>
      </Select>
      {assign.isError && <span role="alert" className="text-xs text-danger">{errorMessage(assign.error)}</span>}
      <ResponsiveSheet
        wide
        open={!!leaderTarget}
        onOpenChange={(o) => { if (!o) setLeaderTarget(null); }}
        title={leaderTarget ? `Overfør ${candidate.name} til ${leaderTarget.name}` : ""}
        description={leaderTarget ? `${leaderTarget.name} blir rekrutterer og leder på intervjuet. Intervjutiden velges etterpå med «Book intervju».` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setLeaderTarget(null)}>Avbryt</Button>
            <Button disabled={assign.isPending} onClick={() => {
              if (!leaderTarget) return;
              assign.mutate({ id: candidate.id, assignTo: leaderTarget.id }, { onSuccess: () => setLeaderTarget(null) });
            }}>
              {assign.isPending ? "Overfører …" : "Overfør"}
            </Button>
          </>
        }
      >
        {leaderTarget && <CalendarWeek leaderId={leaderTarget.id} leaderName={leaderTarget.name} compact />}
      </ResponsiveSheet>
    </span>
  );
}

/** Dana 25.11: «Rekruttert av» — text for everyone, a picker (people + «Ingen») for a superuser and (AB-13) the owner. */
function CreditPicker({ candidate }: { candidate: Candidate }) {
  const options = useCreditOptions(true);
  const setCredit = useSetCandidateCredit();
  const current = candidate.recruitedById ?? NO_OWNER;
  const list = options.data ?? [];
  const known = list.some((o) => o.id === current);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">Rekruttert av:</span>
      <Select value={current} disabled={setCredit.isPending || options.isPending}
              onValueChange={(v) => { if (v !== current) setCredit.mutate({ id: candidate.id, creditedTo: v === NO_OWNER ? null : v }); }}>
        <SelectTrigger size="sm" className="h-8 w-[14rem]" aria-label="Endre rekruttert av">
          <SelectValue placeholder={candidate.recruitedBy || "Ingen"} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_OWNER}>Ingen</SelectItem>
          {!known && current !== NO_OWNER && <SelectItem value={current}>{candidate.recruitedBy || "—"}</SelectItem>}
          {list.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}{o.role === "leder" ? " (leder)" : o.role === "admin" ? " (admin)" : ""}</SelectItem>)}
        </SelectContent>
      </Select>
      {setCredit.isError && <span role="alert" className="text-xs text-danger">{errorMessage(setCredit.error)}</span>}
    </span>
  );
}

/**
 * KAND-01 — «Interesse for senere» is a tag, not a column: a candidate parked for a
 * later campaign keeps a real status, so DASH-05's funnel still counts them. The
 * follow-up date is what turns «senere» into something somebody acts on.
 *
 * Also shows who brought the person in — «Rekruttert av» (master Q4: the promoter
 * field's UI label; «Rekrutterer» is the owner).
 */
export function CandidateTags({ candidate }: { candidate: Candidate }) {
  // Anyone who works candidates (recruiter, sales leader, admin) can hand one on.
  const access = useAccess();
  const canAssign = access.can("candidates.write");
  // AB-13: the owner (anyone who may edit this candidate) sets «Rekruttert av» too, not only a superuser.
  const canCredit = access.can("candidates_master.read") || (canAssign && candidate.canEdit !== false);
  const reasons = useCandidateReasons();
  const setTags = useSetCandidateTags();
  const [followUp, setFollowUp] = React.useState(candidate.followUpOn ?? "");
  const tags = candidate.tags ?? [];
  const labels = Object.fromEntries((reasons.data?.tags ?? []).map((t) => [t.slug, t.label]));

  function toggle(slug: string) {
    const on = tags.includes(slug);
    setTags.mutate({ id: candidate.id, add: on ? [] : [slug], remove: on ? [slug] : [],
                     followUpOn: slug === "interesse-for-senere" ? (on ? null : followUp || null) : undefined });
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          {/* Dana 01.12: «Eier» = who registered the person; «Rekrutterer» is who handles them now. */}
          <span><span className="text-muted-foreground">Eier:</span> {candidate.eier ?? "—"}</span>
          {canAssign
            ? <OwnerPicker candidate={candidate} />
            : <span><span className="text-muted-foreground">Rekrutterer:</span> {candidate.owner || "—"}</span>}
          {canCredit
            ? <CreditPicker candidate={candidate} />
            : <span><span className="text-muted-foreground">Rekruttert av:</span> {candidate.recruitedBy ?? "—"}</span>}
          <span><span className="text-muted-foreground">Kanal:</span> {candidate.source}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tagger">
          <Tag className="size-4 text-muted-foreground" aria-hidden />
          {(reasons.data?.tags ?? []).map((t) => {
            const on = tags.includes(t.slug);
            return (
              <Button key={t.slug} size="sm" variant={on ? "default" : "outline"} className="h-8"
                aria-pressed={on} disabled={setTags.isPending} onClick={() => toggle(t.slug)}>
                {labels[t.slug] ?? t.slug}
              </Button>
            );
          })}
        </div>
        {tags.includes("interesse-for-senere") && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="follow-up" className="text-xs text-muted-foreground">Følg opp</Label>
              <DatePicker id="follow-up" value={followUp} onChange={setFollowUp}
                min={new Date().toLocaleDateString("sv-SE")} />
            </div>
            <Button size="sm" variant="outline" className="h-9" disabled={setTags.isPending}
              onClick={() => setTags.mutate({ id: candidate.id, followUpOn: followUp || null })}>
              Lagre dato
            </Button>
          </div>
        )}
        {setTags.isError && <p role="alert" className="text-sm text-danger">{errorMessage(setTags.error)}</p>}
      </CardContent>
    </Card>
  );
}
