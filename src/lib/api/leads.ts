import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiGet, apiPost, API } from "./client";
import { leadSourceSchema, MANUAL_SOURCES } from "@/lib/lead-sources";
import { qk } from "./keys";
import { leadListSchema, leadMetaSchema, leadSchema, type Lead } from "@/types/lead";

const countsSchema = z.object({
  total: z.number(),
  byStatus: z.record(z.string(), z.number()),
  byChannel: z.record(z.string(), z.number()),
  duplicates: z.number(),
  unassigned: z.number().optional(),     // R3: «Ikke tildelt» (new server only)
});

export type LeadQuery = {
  channel?: string;
  status?: string;
  promoter?: string;
  assignedTo?: string;
  from?: string;
  to?: string;
  q?: string;
  duplicates?: boolean;
  page?: number;
};

function toParams(f: LeadQuery): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (f.channel) out.channel = f.channel;
  if (f.status) out.status = f.status;
  if (f.promoter) out.promoter = f.promoter;
  if (f.assignedTo) out.assignedTo = f.assignedTo;
  if (f.from) out.from = f.from;
  if (f.to) out.to = f.to;
  if (f.q) out.q = f.q;
  if (f.duplicates) out.duplicates = "1";
  if (f.page && f.page > 1) out.page = f.page;
  return out;
}

export function useLeads(filter: LeadQuery) {
  const params = toParams(filter);
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)]),
  ).toString();
  return useQuery({
    queryKey: qk.leads.list(params),
    // Trailing slash on the list: the service mounts the app at /leads/.
    queryFn: () => apiGet(`${API.recruitment}/leads/${qs ? `?${qs}` : ""}`, leadListSchema),
    /*
     * Keeps the previous page on screen while the next one loads, so paging
     * through the inbox does not flash an empty table. The design system calls
     * for a skeleton on first load only.
     */
    placeholderData: (prev) => prev,
  });
}

export function useLeadCounts() {
  return useQuery({
    queryKey: qk.leads.counts(),
    queryFn: () => apiGet(`${API.recruitment}/leads/counts`, countsSchema),
  });
}

/** LEAD-08/09 — channels, campaigns, recruiters and promoters for filters and pickers. */
export function useLeadMeta() {
  return useQuery({
    queryKey: [...qk.leads.all(), "meta"] as const,
    queryFn: () => apiGet(`${API.recruitment}/leads/meta`, leadMetaSchema),
    staleTime: 5 * 60_000,
  });
}

export function useLead(id: string | null) {
  return useQuery({
    queryKey: qk.leads.lead(id ?? ""),
    queryFn: () => apiGet(`${API.recruitment}/leads/${id}`, leadSchema),
    enabled: Boolean(id),
  });
}

/** Everything a lead mutation can move: the inbox, and the candidate list it feeds. */
function invalidateAfterLeadWrite(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: qk.leads.all() });
  qc.invalidateQueries({ queryKey: qk.recruitment.candidates() });
  qc.invalidateQueries({ queryKey: qk.quality.audit() });
}

/** «Ny» on a sales leader's board: every new lead not yet sent on. Polls, so a lead an
 *  admin registers shows up without a reload. */
export function useBoardLeads(enabled: boolean) {
  return useQuery({
    queryKey: [...qk.leads.all(), "board"] as const,
    queryFn: () => apiGet(`${API.recruitment}/leads/board`, z.array(leadSchema)),
    enabled,
    refetchInterval: 30_000,
  });
}

/** «Ta denne»: the leader makes a new lead his own candidate (owner and leader). */
export function useTakeLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiPost(`${API.recruitment}/leads/${id}/take`, z.object({ candidateId: z.string() }), {}),
    onSuccess: () => invalidateAfterLeadWrite(qc),
    // Taken by someone else meanwhile: refresh so the card disappears.
    onError: () => qc.invalidateQueries({ queryKey: qk.leads.all() }),
  });
}

export function useSendLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[]; assignTo?: string }) =>
      apiPost(`${API.recruitment}/leads/send`, z.object({ sent: z.number(), skipped: z.number() }), input),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

export function useAssignLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[]; assignTo: string }) =>
      apiPost(`${API.recruitment}/leads/assign`, z.object({ assigned: z.number(), skipped: z.number().default(0) }), input),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

/** AB-13: set «Rekruttert av» on leads without changing who owns them; `creditedTo: null` = «Ingen». */
export function useCreditLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[]; creditedTo: string | null }) =>
      apiPost(`${API.recruitment}/leads/credit`, z.object({ assigned: z.number(), skipped: z.number().default(0) }), input),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

/** Choose the interview leader (salgsleder) for leads; `leaderId: null` clears it. */
export function useSetLeadLeader() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[]; leaderId: string | null }) =>
      apiPost(`${API.recruitment}/leads/assign`, z.object({ assigned: z.number(), skipped: z.number().default(0) }), input),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

export function useMergeLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { keepId: string; mergeIds: string[] }) =>
      apiPost(`${API.recruitment}/leads/merge`, z.object({ kept: z.string(), merged: z.number() }), input),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

export function useDiscardLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[]; reason?: string }) =>
      apiPost(`${API.recruitment}/leads/discard`, z.object({ discarded: z.number(), skipped: z.number().default(0) }), input),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

const deleteResultSchema = z.object({
  deleted: z.number(),
  also: z.number().default(0),
  candidates: z.number().default(0),
  interviewsCancelled: z.number().default(0),
  skipped: z.number().default(0),
});
export type DeleteLeadsResult = z.infer<typeof deleteResultSchema>;

/**
 * C1 (client 10.11): «Slett» — the person is really removed (the lead, its candidate, a
 * booked interview, notes and messages), whatever the lead's status. Irreversible, so the
 * page confirms with a typed word before calling this.
 */
export function useDeleteLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[] }) =>
      apiPost(`${API.recruitment}/leads/delete`, deleteResultSchema, input),
    onSuccess: () => {
      invalidateAfterLeadWrite(qc);
      qc.invalidateQueries({ queryKey: qk.interviews.all() });
    },
  });
}

/**
 * LEAD-05 — the stand form. The promotor is taken from the token on the server; the
 * client never says who registered the lead. `clientId` makes a retry from the offline
 * queue land once (the server answers 200 with the same lead).
 */
export function useCreateStandLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown> & { clientId: string }) =>
      apiPost(`${API.recruitment}/leads/stand`, leadSchema, input),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

/** The stand form's campaigns (a promotor holds stand.write, not leads.read). */
export function useStandMeta() {
  return useQuery({
    queryKey: [...qk.leads.all(), "stand-meta"] as const,
    queryFn: () => apiGet(`${API.recruitment}/leads/stand/meta`,
                          z.object({ campaigns: z.array(z.object({ id: z.string(), name: z.string() })),
                                     // R1: the source picker (older servers send none → the fixed 7)
                                     sources: z.array(leadSourceSchema).default(MANUAL_SOURCES),
                                     defaultSource: z.string().default("stand") })),
    staleTime: 10 * 60_000,
  });
}

/** LEAD-07 — undo a merge (admin only; the server answers 403 otherwise). */
export function useUnmergeLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string }) =>
      apiPost(`${API.recruitment}/leads/${input.id}/unmerge`, z.object({ restored: z.number() }), {}),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

/** LEAD-07 — «ikke duplikat»: the mark disappears for both leads. */
export function useDismissDuplicate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; otherId: string }) =>
      apiPost(`${API.recruitment}/leads/${input.id}/not-duplicate`, z.object({ dismissed: z.number() }),
              { otherId: input.otherId }),
    onSuccess: () => invalidateAfterLeadWrite(qc),
  });
}

export type { Lead };
