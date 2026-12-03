// Canonical models (blueprint section 5). Phase 1 covers Core + Wellbeing records and the sync outbox.
// TODO(Phase 4): plan schema. TODO(Phase 8): workspace, project, sharedCommitment, auditEvent schemas.
import * as E from './enums.ts';
import { schema, t } from './validate.ts';
import type { Schema } from './validate.ts';

const N = t.nullable;
const after = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && Date.parse(b) > Date.parse(a);

export type Origin = (typeof E.ORIGINS)[number];
export interface FieldOrigin { value?: unknown; origin: Origin; sourceText?: string | null; confirmedAt?: string | null }
export type ProcessingState = (typeof E.PROCESSING_STATES)[number];

export interface Capture { id: string; ownerId: string; sourceType: (typeof E.SOURCE_TYPES)[number]; originalContent: string; originalLanguage: string;
  createdAt: string; updatedAt: string; processingState: ProcessingState; trustZone: (typeof E.TRUST_ZONES)[number]; interpretationVersion: number; deletedAt: string | null }
export const captureSchema: Schema<Capture> = schema('capture', {
  id: t.uuid(), ownerId: t.uuid(), sourceType: t.enm(E.SOURCE_TYPES), originalContent: t.str(20000, 1), originalLanguage: t.str(20),
  createdAt: t.instant(), updatedAt: t.instant(), processingState: t.enm(E.PROCESSING_STATES), trustZone: t.enm(E.TRUST_ZONES),
  interpretationVersion: t.int(), deletedAt: N(t.instant()) });

export interface Commitment { id: string; ownerId: string; scope: 'personal' | 'shared'; title: string; brief: string | null;
  status: (typeof E.COMMITMENT_STATUS)[number]; commitmentStrength: (typeof E.STRENGTHS)[number]; importance: (typeof E.IMPORTANCE)[number];
  consequence: (typeof E.CONSEQUENCES)[number]; energyRequired: (typeof E.ENERGY)[number]; estimatedMinutes: number | null; actualMinutes: number;
  deadlineDate: string | null; deadlineAt: string | null; deadlineHasExplicitTime: boolean; plannedStart: string | null; plannedEnd: string | null;
  remindAt: string | null; waitingFor: string | null; blockedByIds: string[]; contextTags: string[]; sourceCaptureId: string | null;
  fieldOrigins: Record<string, FieldOrigin>; createdAt: string; updatedAt: string; completedAt: string | null; releasedAt: string | null;
  deletedAt: string | null; version: number }
// No priority score field exists on purpose (blueprint 5.2): unknown fields are rejected.
export const commitmentSchema: Schema<Commitment> = schema('commitment', {
  id: t.uuid(), ownerId: t.uuid(), scope: t.enm(E.COMMITMENT_SCOPES), title: t.str(120, 1), brief: N(t.str(240)), status: t.enm(E.COMMITMENT_STATUS),
  commitmentStrength: t.enm(E.STRENGTHS), importance: t.enm(E.IMPORTANCE), consequence: t.enm(E.CONSEQUENCES), energyRequired: t.enm(E.ENERGY),
  estimatedMinutes: N(t.int(1, 100000)), actualMinutes: t.int(0, 100000), deadlineDate: N(t.date()), deadlineAt: N(t.instant()), deadlineHasExplicitTime: t.bool(),
  plannedStart: N(t.instant()), plannedEnd: N(t.instant()), remindAt: N(t.instant()), waitingFor: N(t.str(200)), blockedByIds: t.arr({ kind: 'uuid' }),
  contextTags: t.arr({ kind: 'str', max: 40 }, 30), sourceCaptureId: N(t.uuid()), fieldOrigins: t.any(), createdAt: t.instant(), updatedAt: t.instant(),
  completedAt: N(t.instant()), releasedAt: N(t.instant()), deletedAt: N(t.instant()), version: t.int(1) },
  (o) => {
    if (o.deadlineHasExplicitTime && !o.deadlineAt) return 'deadlineAt is required when deadlineHasExplicitTime is true';
    if (!o.deadlineHasExplicitTime && o.deadlineAt) return 'deadlineAt must be null for a date-only deadline';
    if (o.plannedStart && o.plannedEnd && !after(o.plannedStart, o.plannedEnd)) return 'plannedEnd must be after plannedStart';
    const fo = o.fieldOrigins;
    if (typeof fo !== 'object' || fo === null || Array.isArray(fo)) return 'fieldOrigins must be an object';
    for (const [k, v] of Object.entries(fo as Record<string, any>)) if (!v || !(E.ORIGINS as readonly string[]).includes(v.origin)) return `fieldOrigins.${k}: invalid origin`;
    return null; });

export interface Step { id: string; commitmentId: string; title: string; estimatedMinutes: number | null; requiredContext: string[]; origin: Origin;
  accepted: boolean; status: (typeof E.STEP_STATUS)[number]; dependsOnStepIds: string[]; completionEffect: string | null; createdAt: string; updatedAt: string }
export const stepSchema: Schema<Step> = schema('step', {
  id: t.uuid(), commitmentId: t.uuid(), title: t.str(200, 1), estimatedMinutes: N(t.int(1, 1440)), requiredContext: t.arr({ kind: 'str', max: 80 }, 20),
  origin: t.enm(E.ORIGINS), accepted: t.bool(), status: t.enm(E.STEP_STATUS), dependsOnStepIds: t.arr({ kind: 'uuid' }), completionEffect: N(t.str(200)),
  createdAt: t.instant(), updatedAt: t.instant() });

export type Rec = { id: string } & Record<string, unknown>;
export const eventSchema: Schema<Rec> = schema('event', {
  id: t.uuid(), ownerId: t.uuid(), scope: t.enm(E.EVENT_SCOPES), title: t.str(200, 1), startsAt: t.instant(), endsAt: t.instant(), timezone: t.tz(),
  mobility: t.enm(E.MOBILITY), source: t.str(40), externalProvider: N(t.str(40)), externalId: N(t.str(200)), createdAt: t.instant(), updatedAt: t.instant() },
  (o) => (after(o.startsAt, o.endsAt) ? null : 'endsAt must be after startsAt'));
export const workBlockSchema: Schema<Rec> = schema('workBlock', {
  id: t.uuid(), ownerId: t.uuid(), commitmentId: t.uuid(), planId: N(t.uuid()), startsAt: t.instant(), endsAt: t.instant(), timezone: t.tz(),
  mobility: t.enm(E.MOBILITY), privacyScope: t.enm(['private', 'busy_only']), status: t.enm(E.BLOCK_STATUS), externalProvider: N(t.str(40)), externalId: N(t.str(200)),
  createdAt: t.instant(), updatedAt: t.instant() }, (o) => (after(o.startsAt, o.endsAt) ? null : 'endsAt must be after startsAt'));
export const wellbeingEntrySchema: Schema<Rec> = schema('wellbeingEntry', {
  id: t.uuid(), ownerId: t.uuid(), recordedAt: t.instant(), category: t.enm(E.WELLBEING_CATEGORIES), value: t.any(), unit: N(t.str(20)), note: N(t.str(5000)),
  source: t.enm(['manual', 'wearable', 'imported']), consentScope: t.arr({ kind: 'enum', values: E.CONSENT_SCOPES }, 10), retentionClass: t.enm(['standard', 'short', 'until_deleted']),
  createdAt: t.instant(), updatedAt: t.instant(), deletedAt: N(t.instant()) },
  (o) => (typeof o.value === 'string' || typeof o.value === 'number' ? null : 'value must be text or a number'));
// A CapacityProfile is never a diagnosis (blueprint 5.8). `id` is added as the storage key.
export const capacityProfileSchema: Schema<Rec> = schema('capacityProfile', {
  id: t.uuid(), ownerId: t.uuid(), effectiveFrom: t.date(), effectiveUntil: N(t.date()), level: t.enm(E.CAPACITY_LEVELS), focusCapacityMinutes: t.int(0, 1440),
  preferredBlockMinutes: t.int(5, 480), maximumDemandingBlocks: t.int(0, 20), recoveryBufferMinutes: t.int(0, 480), notificationTolerance: t.enm(['normal', 'quiet', 'minimal']),
  origin: t.enm(['user_selected', 'user_accepted_suggestion']) });

export interface Mutation { operationId: string; deviceId: string; sequence: number; entityType: string; entityId: string; operation: (typeof E.OPERATIONS)[number];
  payload: unknown; baseVersion: number; createdAt: string; attemptCount: number; status: (typeof E.MUTATION_STATUS)[number]; lastError: string | null }
export const mutationSchema: Schema<Mutation> = schema('mutation', {
  operationId: t.uuid(), deviceId: t.str(100, 1), sequence: t.int(1), entityType: t.str(40, 1), entityId: t.uuid(), operation: t.enm(E.OPERATIONS), payload: t.any(),
  baseVersion: t.int(0), createdAt: t.instant(), attemptCount: t.int(0), status: t.enm(E.MUTATION_STATUS), lastError: N(t.str(500)) });

/** Used by backup/import to validate every record before anything is written. */
export const SCHEMAS: Record<string, Schema<unknown>> = {
  captures: captureSchema, commitments: commitmentSchema, steps: stepSchema, events: eventSchema, workBlocks: workBlockSchema,
  wellbeingEntries: wellbeingEntrySchema, capacityProfiles: capacityProfileSchema };
