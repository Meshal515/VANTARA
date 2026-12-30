export const LUNA_MODEL: string;
export const LUNA_RESPONSES_URL: string;
export const LUNA_STYLE_RULES: string;
export const LUNA_EXAMPLES: string;
export const LUNA_STREAM_PROMPT: string;
export const LUNA_RETRY_NOTE: string;
export const LUNA_STREAM_SCHEMA: Record<string, unknown>;
export const LUNA_EFFORTS: readonly string[];

export const LETTERING_ROLES: readonly string[];
export const LETTERING_INKS: readonly string[];
export const LETTERING_INTENSITIES: readonly string[];
export const LETTERING_SCHEMA: { type: 'object'; additionalProperties: false; required: string[]; properties: Record<string, unknown> };
export interface LetteringStyle { role: string; ink: string; intensity: string; emphasis: string[] }
export function normalizeLettering(raw: unknown, arabic: string | null): LetteringStyle;
export function validateGodTranslation(source: string, arabic: string | null): boolean;
export function safeGodTranslation(source: string, arabic: string | null): string | null;

export type LunaKind = 'speech' | 'thought' | 'narration' | 'sign' | 'sfx' | 'credit';
export interface LunaRegionIn { id: string; source: string; kind: string; box: [number, number, number, number]; conf?: number }
export interface LunaRegionOut { id: string; source: string; kind: LunaKind; arabic: string | null; speaker: string | null; mood?: string; emphasis?: string[]; recipe?: LunaRecipe; lettering?: LetteringStyle }
/** وصفة لحظة نادرة (العقد 6). */
export interface LunaRecipe {
  why: string; weight: number; ink: string[]; flow: 'across' | 'down'; edge: string; fx: Array<{ k: string; amt: number; color?: string }>;
  grow: [number, number] | null; hit: string | null; lean: number; rise: number;
}
export interface LunaLook { name: string; kind: 'person' | 'family' | 'faction'; color: string; accent: string | null; look: string; basis: 'art' | 'text' }
export interface LunaMemory {
  terms: Array<{ term: string; arabic: string; kind: string | null; note: string | null }>;
  characters: Array<{ name: string; arabic: string; gender: string | null; voice: string | null; presence?: string | null; late?: unknown }>;
  summaries: string[];
  recent: Array<{ speaker: string | null; arabic: string }>;
  style: string | null;
  profile?: string | null;
  looks?: LunaLook[];
  quiet?: boolean;
}
export interface LunaPage { key: string; number: number; regions: LunaRegionIn[]; saved?: LunaRegionOut[]; image?: string }
export interface LunaContext { seriesTitle: string | null; chapterNumber: number | null; sourceLang: string; before?: string[] }
export interface LunaUsage { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } }
export type LunaPageOut = { regions: LunaRegionOut[]; summary: string | null; fresh: number } | { status: number; error: string };
export interface LunaGroupResult {
  pages: Map<string, LunaPageOut>;
  terms: Array<Record<string, unknown>>;
  characters: Array<Record<string, unknown>>;
  usd: number;
  model: string | null;
  moment: { why: string; weight: number; fx: boolean } | null;
  presences: Array<{ name: string; presence: string }>;
  weighed: { why: string | null; weight: number } | null;
  perf: { providerNetworkMs: number; firstRegionMs: number | null; linesMs: number | null; calls: number };
}
export const LUNA_MOODS: readonly string[];
export function readableCase(source: string, names?: string[]): string;
export function splitEmphasis(value: string | null): { arabic: string | null; emphasis: string[] };
export function tidyArabic<T extends string | null>(value: T, layers?: boolean): T;
export function lunaTierOf(options?: { urgent?: boolean; background?: boolean }): string | null;
export function lunaCostOf(usage: LunaUsage | undefined, tier?: string | null): number;
export function lunaError(status: number, body: unknown): { status: number; error: string };
export function relevantMemory(memory: LunaMemory, sources: string[]): LunaMemory;
export function lunaRequestBody(input: { asked: Array<{ i: number; page: LunaPage; region: LunaRegionIn }>; context: LunaContext; memory: LunaMemory; effort?: string; tier?: string | null; model?: string; note?: string; drafts?: Map<number, { arabic: string | null }> | null }): Record<string, unknown>;
export function createSseReader(on: { onText: (text: string) => void; onEnd: (event: string, data: unknown) => void }): { push(chunk: string): void; end(): void };
export function createItemScanner(onItem: (key: string, value: Record<string, unknown>) => void, onClose?: (key: string) => void): (piece: string) => void;
export function runLunaGroup(input: {
  pages: LunaPage[]; context: LunaContext; memory: LunaMemory; effort: string; tier?: string | null; model?: string; review?: boolean;
  call: (body: Record<string, unknown>) => Promise<{ status: number; chunks?: AsyncIterable<string>; error?: unknown }>;
  onRegion?: (key: string, region: { id: string; arabic: string | null; kind: LunaKind; mood: string; emphasis: string[] }) => void;
  sleep?: ((ms: number) => Promise<void>) | undefined;
  clock?: () => number;
}): Promise<LunaGroupResult>;
export const LUNA_GENRES: readonly string[];
export function buildLunaProfile(input: {
  title: string | null; lines: Array<{ source: string; arabic: string }>; earlier?: string | null;
  characters?: Array<{ name: string; arabic: string; gender: string | null }>; tier?: string | null; model?: string;
  call: (body: Record<string, unknown>) => Promise<{ status: number; chunks?: AsyncIterable<string>; error?: unknown }>;
}): Promise<{ usd: number; notes?: string; genre?: string | null; voices?: Array<{ name: string; voice: string; presence: string | null }>; quiet?: boolean }>;
export function sameName(a: string | null, b: string | null): boolean;
export function settlePresence(was: string | null | undefined, now: string | null | undefined): string | null;
export function steadyVoices(regions: LunaRegionOut[], memory: Partial<LunaMemory> | null, cast?: Array<{ name: string; presence: string }>): LunaRegionOut[];
export const LOOKS_MAX_PAGES: number;
export const MOMENTS_PER_CHAPTER: number;
export const LOOKS_IDLE_LIMIT: number;
export function pagesWorthALook(pages: Array<{ key: string; regions: LunaRegionOut[] }>, characters?: Array<{ name: string }>): string[];
export function readLunaLooks(input: {
  title: string | null; pages: Array<{ image: string; lines: string[] }>; characters?: Array<{ name: string; gender: string | null }>; known?: LunaLook[]; tier?: string | null; model?: string;
  call: (body: Record<string, unknown>) => Promise<{ status: number; chunks?: AsyncIterable<string>; error?: unknown }>;
}): Promise<{ usd: number; looks: LunaLook[] }>;
export function mergeLooks(known: LunaLook[], found: LunaLook[]): LunaLook[];
/** ما حُفظ للصفحة بمعرّفات أخرى: المعرّف ثم النص. `regions` بمعرّفات الطلب، و`rest` ما لم يُطلب. */
export function matchSaved<T extends { id: string; source: string; kind: string; arabic: string | null }>(asked: Array<{ id: string; source: string }>, saved: T[] | null | undefined): { regions: T[]; rest: T[] };
export function harmonizeRegions(regions: LunaRegionOut[], pairs: Array<{ from: string; to: string }>): LunaRegionOut[];
