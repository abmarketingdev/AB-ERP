import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiGet, apiPost, API } from "./client";
import { qk } from "./keys";
import { leadSourceSchema, MANUAL_SOURCES } from "@/lib/lead-sources";
import { IS_MOCK } from "@/lib/data-source";
import {
  candidateListSchema,
  candidateReasonsSchema,
  candidateSchema,
  stageListSchema,
  type NewCandidate,
} from "@/types/recruitment";

const newCandidateMetaSchema = z.object({
  channels: z.array(z.object({ key: z.string(), name: z.string() })),
  campaigns: z.array(z.object({ id: z.string(), name: z.string() })),
  // R1 (client 09.11): the 7 manual sources, «Stand» first and preselected.
  sources: z.array(leadSourceSchema).default(MANUAL_SOURCES),
  defaultSource: z.string().default("stand"),
});

/** «Ny kandidat» options from the API (active channels and campaigns), not from the board. */
export function useNewCandidateMeta(enabled: boolean) {
  return useQuery({
    queryKey: ["recruitment", "new-candidate-meta"] as const,
    queryFn: () => apiGet(`${API.recruitment}/candidates/new-meta`, newCandidateMetaSchema),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

// Dana 25.11: a superuser may set or clear «Rekruttert av» afterwards.
const creditOptionsSchema = z.array(z.object({ id: z.string(), name: z.string(), role: z.string().optional() }));
export function useCreditOptions(enabled: boolean) {
  return useQuery({
    queryKey: ["recruitment", "credit-options"] as const,
    queryFn: () => apiGet(`${API.recruitment}/candidates/credit-options`, creditOptionsSchema),
    enabled,
    staleTime: 5 * 60_000,
  });
}
/** Dana 01.12: «Ansatt» — a superuser marks the person employed directly (hired outside the flow). */
export function useHireCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string }) => apiPost(`${API.recruitment}/candidates/${vars.id}/hire`, candidateSchema, {}),
    onSuccess: (updated) => writeCandidate(qc, updated),
  });
}
export function useSetCandidateCredit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; creditedTo: string | null }) =>
      apiPost(`${API.recruitment}/candidates/${vars.id}/credit`, candidateSchema, { creditedTo: vars.creditedTo }),
    onSuccess: (updated) => writeCandidate(qc, updated),
  });
}

const transferTargetsSchema = z.array(z.object({
  id: z.string(), name: z.string(), role: z.enum(["leder", "rekrutterer"]),
}));

/** Who a candidate can be handed to: sales leaders and recruiters (not oneself, not admins). */
export function useTransferTargets(enabled: boolean) {
  return useQuery({
    queryKey: ["recruitment", "transfer-targets"] as const,
    queryFn: () => apiGet(`${API.recruitment}/candidates/transfer-targets`, transferTargetsSchema),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useStages() {
  return useQuery({
    queryKey: qk.recruitment.stages(),
    queryFn: () => apiGet(`${API.recruitment}/candidates/stages`, stageListSchema),
    staleTime: Infinity, // stage set does not change during a session
  });
}

export function useCandidates() {
  return useQuery({
    queryKey: qk.recruitment.candidates(),
    queryFn: () => apiGet(`${API.recruitment}/candidates/`, candidateListSchema),
  });
}

/** R8 «Sendt til kandidaten»: every e-mail/SMS the candidate got, newest first (server-scoped
 *  like the candidate; booking/opt-out links arrive masked). */
export const candidateMessageSchema = z.object({
  id: z.string(),
  channel: z.string(),
  channelLabel: z.string(),
  template: z.string(),
  label: z.string(),
  to: z.string(),
  subject: z.string(),
  body: z.string(),
  status: z.string(),
  statusLabel: z.string(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  sendAfter: z.string().nullable(),
  error: z.string(),
}).loose();
export type CandidateMessage = z.infer<typeof candidateMessageSchema>;

export function useCandidateMessages(id: string) {
  return useQuery({
    queryKey: [...qk.recruitment.candidate(id), "messages"] as const,
    queryFn: () => apiGet(`${API.recruitment}/candidates/${id}/messages/`, z.array(candidateMessageSchema)),
    enabled: Boolean(id) && !IS_MOCK,
  });
}

export function useCandidate(id: string) {
  return useQuery({
    queryKey: qk.recruitment.candidate(id),
    queryFn: () => apiGet(`${API.recruitment}/candidates/${id}`, candidateSchema),
    enabled: Boolean(id),
  });
}

/** New candidate. The row exists in the list before the network settles. */
export function useCreateCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: NewCandidate) =>
      apiPost(`${API.recruitment}/candidates/`, candidateSchema, input),
    onSuccess: (created) => {
      qc.setQueryData(qk.recruitment.candidates(), (old: unknown) =>
        Array.isArray(old) ? [created, ...old] : old,
      );
      qc.invalidateQueries({ queryKey: qk.quality.audit() });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: qk.recruitment.candidates() });
    },
  });
}

/** Advancing a stage appends to history — it never overwrites (FR-R-03). */
/**
 * FR-R-10 — end the process. Access stops now; retention runs on for an agreed
 * period so the reason for the decision can still be shown.
 */
export function useCloseCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; reason: string }) =>
      apiPost(`${API.hr}/recruitment/candidates/${vars.id}/close`, candidateSchema, {
        reason: vars.reason,
      }),
    onSettled: (_d, _e, vars) => {
      qc.invalidateQueries({ queryKey: qk.recruitment.candidate(vars.id) });
      qc.invalidateQueries({ queryKey: qk.recruitment.candidates() });
      qc.invalidateQueries({ queryKey: qk.quality.audit() });
    },
  });
}

/** FR-R-10 — carry out the deletion the retention rule promised. */
export function useMinimiseCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string }) =>
      apiPost(`${API.hr}/recruitment/candidates/${vars.id}/minimise`, candidateSchema, {}),
    onSettled: (_d, _e, vars) => {
      qc.invalidateQueries({ queryKey: qk.recruitment.candidate(vars.id) });
      qc.invalidateQueries({ queryKey: qk.recruitment.candidates() });
      qc.invalidateQueries({ queryKey: qk.quality.audit() });
    },
  });
}

/**
 * KAND-02 — move a candidate. A refusal comes back as ApiError 409 with
 * `{message, code, requires}` (parse with `moveRefusalSchema`): the board shows the
 * message and, when `requires` is set, opens that form instead of snapping back silently.
 * `reasonCode` is a code from `useCandidateReasons()` (KAND-07), never free text.
 */
export function useAdvanceStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      candidateId: string;
      toStageId: string;
      fields: Record<string, string>;
      reasonCode?: string;
      sendRejection?: boolean;
    }) =>
      apiPost(`${API.recruitment}/candidates/${vars.candidateId}/advance`, candidateSchema, {
        toStageId: vars.toStageId,
        fields: vars.fields,
        reasonCode: vars.reasonCode,
        sendRejection: vars.sendRejection,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(qk.recruitment.candidate(updated.id), updated);
      qc.setQueryData(qk.recruitment.candidates(), (old: unknown) =>
        Array.isArray(old)
          ? old.map((c) => ((c as { id: string }).id === updated.id ? updated : c))
          : old,
      );
      qc.invalidateQueries({ queryKey: qk.quality.audit() });
    },
  });
}

/**
 * GODK-02 — the approval decision.
 *
 * Deliberately one mutation with a `decision` rather than approve() and
 * reject(): they are the same transition with a different outcome, and the
 * comment is required on a rejection by the screen, not by two code paths that
 * can drift.
 */
export function useCandidateDecision() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; decision: "godkjent" | "avvist"; comment: string }) =>
      apiPost(`${API.hr}/recruitment/candidates/${vars.id}/decision`, candidateSchema, {
        decision: vars.decision,
        comment: vars.comment,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(qk.recruitment.candidate(updated.id), updated);
      qc.invalidateQueries({ queryKey: qk.recruitment.candidates() });
      qc.invalidateQueries({ queryKey: qk.quality.audit() });
    },
  });
}

/** KAND-07 reasons (codes + labels) and KAND-01 tags, from the server. */
export function useCandidateReasons() {
  return useQuery({
    queryKey: [...qk.recruitment.stages(), "reasons"] as const,
    queryFn: () => apiGet(`${API.recruitment}/candidates/reasons`, candidateReasonsSchema),
    staleTime: Infinity,
  });
}

const previewSchema = z.object({ channel: z.string().nullable(), subject: z.string(), body: z.string() });

/** KAND-07 — exactly the message an automatic rejection would send, before sending it. */
export function useRejectionPreview(id: string, reason: string | null) {
  return useQuery({
    queryKey: [...qk.recruitment.candidate(id), "rejection-preview", reason] as const,
    queryFn: () => apiGet(`${API.recruitment}/candidates/${id}/rejection-preview?reason=${encodeURIComponent(reason ?? "")}`,
                          previewSchema),
    enabled: Boolean(id && reason),
  });
}

function writeCandidate(qc: ReturnType<typeof useQueryClient>, updated: { id: string }) {
  qc.setQueryData(qk.recruitment.candidate(updated.id), updated);
  qc.invalidateQueries({ queryKey: qk.recruitment.candidates() });
  qc.invalidateQueries({ queryKey: qk.quality.audit() });
}

/** KAND-01 — add/remove tags, e.g. «Interesse for senere» with a follow-up date. */
export function useSetCandidateTags() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; add?: string[]; remove?: string[]; followUpOn?: string | null }) =>
      apiPost(`${API.recruitment}/candidates/${vars.id}/tags`, candidateSchema,
              { add: vars.add ?? [], remove: vars.remove ?? [], followUpOn: vars.followUpOn }),
    onSuccess: (updated) => writeCandidate(qc, updated),
  });
}

/** C6 (client 10.11): the «E-post til kandidaten» switch on the card. */
export function useSetEmailEnabled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; emailEnabled: boolean }) =>
      apiPost(`${API.recruitment}/candidates/${vars.id}/contact-settings`, candidateSchema,
              { emailEnabled: vars.emailEnabled }),
    onSuccess: (updated) => writeCandidate(qc, updated),
  });
}

/** LEAD-09 — hand the candidate to a colleague. */
export function useAssignCandidate() {
  const qc = useQueryClient();
  return useMutation({
    // `assignTo: null` = «Ingen» (Dana 25.11): clears the owner; admins only, server-side.
    mutationFn: (vars: { id: string; assignTo: string | null }) =>
      apiPost(`${API.recruitment}/candidates/${vars.id}/assign`, candidateSchema, { assignTo: vars.assignTo }),
    onSuccess: (updated) => writeCandidate(qc, updated),
  });
}

/** KAND-09 — people a private note can be shared with (users who can read candidates). */
export function useNoteAudience(enabled: boolean) {
  return useQuery({
    queryKey: [...qk.recruitment.stages(), "note-audience"] as const,
    queryFn: () => apiGet(`${API.recruitment}/candidates/note-audience`,
                          z.array(z.object({ id: z.string(), name: z.string() }))),
    enabled,
    staleTime: 5 * 60_000,
  });
}
