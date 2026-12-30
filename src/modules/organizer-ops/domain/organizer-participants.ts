import { z } from "zod";
import { computeTotalPages, parseStrictPositiveInteger } from "@/modules/catalog/domain/catalog";
import {
  CurrencyEurSchema,
  NonNegativeCentsSchema,
  ReservedOrValidEmailSchema,
  UtcTimestampSchema,
} from "@/shared/contracts/catalog";
import {
  PG_INT32_MAX,
  PRO_EVENTS_DEFAULT_PAGE,
  PRO_EVENTS_DEFAULT_PAGE_SIZE,
  PRO_EVENTS_MAX_PAGE,
  PRO_EVENTS_MAX_PAGE_SIZE,
} from "./organizer-events";

export const PARTICIPANT_ROSTER_STATUSES = [
  "CONFIRMED",
  "PENDING_PAYMENT",
  "CANCELLED",
  "REFUNDED",
] as const;

export type ParticipantRosterStatus = (typeof PARTICIPANT_ROSTER_STATUSES)[number];

export const ParticipantRosterStatusSchema = z.enum(PARTICIPANT_ROSTER_STATUSES);

export const ParticipantEventIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

function strictPositiveIntQueryField(max: number, defaultValue: number) {
  return z
    .unknown()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) {
        return defaultValue;
      }
      const parsed = parseStrictPositiveInteger(value);
      if (parsed === null || parsed > max) {
        ctx.addIssue({
          code: "custom",
          message: `Expected an integer between 1 and ${max}.`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

export const EventParticipantsQuerySchema = z.strictObject({
  modalidadId: z
    .string()
    .pipe(z.uuid())
    .transform((value) => value.toLowerCase())
    .optional(),
  estado: ParticipantRosterStatusSchema.optional(),
  pagina: strictPositiveIntQueryField(PRO_EVENTS_MAX_PAGE, PRO_EVENTS_DEFAULT_PAGE),
  pageSize: strictPositiveIntQueryField(PRO_EVENTS_MAX_PAGE_SIZE, PRO_EVENTS_DEFAULT_PAGE_SIZE),
});

export type EventParticipantsQuery = z.infer<typeof EventParticipantsQuerySchema>;

export const OrganizerParticipantRowDtoSchema = z.strictObject({
  registrationId: z.uuid(),
  registrationCode: z.string().min(1),
  status: ParticipantRosterStatusSchema,
  eventModalityId: z.uuid(),
  modalityName: z.string().min(1),
  totalCents: NonNegativeCentsSchema.max(PG_INT32_MAX),
  currency: CurrencyEurSchema,
  confirmedAtUtc: UtcTimestampSchema.nullable(),
  fullName: z.string().min(1),
  email: ReservedOrValidEmailSchema,
  phone: z.string().nullable(),
  emergencyContact: z.string().nullable(),
  clubOrTeam: z.string().nullable(),
  documentType: z.null(),
  documentNumber: z.null(),
  anonymizedAtUtc: UtcTimestampSchema.nullable(),
});

export type OrganizerParticipantRowDto = z.infer<typeof OrganizerParticipantRowDtoSchema>;

export const OrganizerParticipantsListResponseSchema = z.strictObject({
  items: z.array(OrganizerParticipantRowDtoSchema).max(PRO_EVENTS_MAX_PAGE_SIZE),
  pagina: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(PRO_EVENTS_MAX_PAGE_SIZE),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export type OrganizerParticipantsListResponse = z.infer<
  typeof OrganizerParticipantsListResponseSchema
>;

export interface OrganizerParticipantRowInput {
  readonly registrationId: string;
  readonly registrationCode: string;
  readonly status: ParticipantRosterStatus;
  readonly eventModalityId: string;
  readonly modalityName: string;
  readonly totalCents: number;
  readonly currency: string;
  readonly confirmedAtUtc: string | null;
  readonly fullName: string;
  readonly email: string;
  readonly phone: string | null;
  readonly emergencyContact: string | null;
  readonly clubOrTeam: string | null;
  readonly anonymizedAtUtc: string | null;
}

export function buildOrganizerParticipantsListResponse(
  rows: readonly OrganizerParticipantRowInput[],
  pagina: number,
  pageSize: number,
  totalItems: number,
): OrganizerParticipantsListResponse {
  return OrganizerParticipantsListResponseSchema.parse({
    items: rows.map((row) => ({
      registrationId: row.registrationId,
      registrationCode: row.registrationCode,
      status: row.status,
      eventModalityId: row.eventModalityId,
      modalityName: row.modalityName,
      totalCents: row.totalCents,
      currency: row.currency,
      confirmedAtUtc: row.confirmedAtUtc,
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      emergencyContact: row.emergencyContact,
      clubOrTeam: row.clubOrTeam,
      documentType: null,
      documentNumber: null,
      anonymizedAtUtc: row.anonymizedAtUtc,
    })),
    pagina,
    pageSize,
    totalItems,
    totalPages: computeTotalPages(totalItems, pageSize),
  });
}
