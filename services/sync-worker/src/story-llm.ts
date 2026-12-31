/**
 * عميل DeepSeek (صيغة OpenAI) لتعريب قصص الأفلام والمسلسلات، لا لغيره: «رفيق» حُذف (قرار المالك، 31 ديسمبر 2026) لأن كل من
 * يستعمله يصرف من مفتاح صاحب الخادم.
 *
 * كل نداء يُسجَّل بكلفته الفعلية (محفوظ/جديد/إخراج، والذروة ضعف)، وسقف الشهر للخادم كله: إذا بلغه وقف النداء. اسما الجدولين
 * (`rafiq_spend`, `rafiq_usage`) ومتغير السقف باقية كما هي: هي أسماء ما هو منشور، وتغييرها يصفّر العدّاد أو يرفع سقفًا خُفّض.
 */

import type { D1Database } from './types.ts';

type Fetch = typeof fetch;

export interface LlmEnv {
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  RAFIQ_MODEL?: string;
  RAFIQ_MONTHLY_BUDGET_USD?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CallOpts {
  maxTokens?: number;
  /** للمحاسبة: من طلب ولأي غرض. */
  userId?: string;
  purpose: string;
}

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
}

const DEFAULT_BUDGET_USD = 5;
const DEFAULT_MODEL = 'deepseek-flash';
/** دولار لكل مليون توكن خارج الذروة، من صفحة DeepSeek. نموذج لا نعرفه يُحسب بسعر الأغلى: لا نقلّل التقدير. */
const PRICE: Record<string, { hit: number; miss: number; out: number }> = { [DEFAULT_MODEL]: { hit: 0.003, miss: 0.15, out: 0.6 } };
const DEAREST = { hit: 0.022, miss: 0.66, out: 1.98 };

export class LlmError extends Error {
  constructor(public code: 'not_configured' | 'budget' | 'upstream' | 'bad_output') {
    super(code);
  }
}

const month = (now: number) => new Date(now).toISOString().slice(0, 7);

/** ساعات الذروة بتوقيت UTC في أيام العمل (الاثنين–الجمعة): السعر ضعف. */
function isPeak(now: number): boolean {
  const d = new Date(now), day = d.getUTCDay(), h = d.getUTCHours();
  return day !== 0 && day !== 6 && ((h >= 1 && h < 4) || (h >= 6 && h < 10));
}

function costOf(usage: Usage | undefined, model: string, now: number): number {
  if (!usage) return 0;
  const p = PRICE[model] ?? DEAREST;
  const hit = usage.prompt_cache_hit_tokens ?? 0;
  const miss = usage.prompt_cache_miss_tokens ?? Math.max(0, (usage.prompt_tokens ?? 0) - hit);
  const base = (hit * p.hit + miss * p.miss + (usage.completion_tokens ?? 0) * p.out) / 1_000_000;
  return isPeak(now) ? base * 2 : base;
}

async function spent(db: D1Database, env: LlmEnv, now: number): Promise<boolean> {
  const n = Number(env.RAFIQ_MONTHLY_BUDGET_USD);
  const budget = Number.isFinite(n) && n > 0 ? n : DEFAULT_BUDGET_USD;
  const row = await db.prepare('SELECT usd FROM rafiq_spend WHERE month = ?').bind(month(now)).first<{ usd: number }>();
  return (row?.usd ?? 0) >= budget;
}

async function record(db: D1Database, now: number, model: string, usage: Usage | undefined, opts: CallOpts, latency: number, ok: boolean): Promise<void> {
  const usd = costOf(usage, model, now);
  const hit = usage?.prompt_cache_hit_tokens ?? 0;
  const miss = usage?.prompt_cache_miss_tokens ?? Math.max(0, (usage?.prompt_tokens ?? 0) - hit);
  await db.batch([
    db
      .prepare('INSERT INTO rafiq_spend (month, usd, calls) VALUES (?, ?, 1) ON CONFLICT (month) DO UPDATE SET usd = usd + excluded.usd, calls = calls + 1')
      .bind(month(now), usd),
    db
      .prepare(
        `INSERT INTO rafiq_usage (id, user_id, request_id, skill, purpose, model, effort, input_hit, input_miss, output_tokens, reasoning_tokens, usd, latency_ms, ok, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        opts.userId ?? '',
        null,
        null,
        opts.purpose,
        model,
        'none',
        hit,
        miss,
        usage?.completion_tokens ?? 0,
        usage?.completion_tokens_details?.reasoning_tokens ?? 0,
        usd,
        latency,
        ok ? 1 : 0,
        now,
      ),
  ]);
}

/** نداء JSON كامل. يقف قبل أن يُصرف شيء إن لم يكن مفتاح أو بلغ الشهر سقفه. */
export async function chatJson<T>(db: D1Database, env: LlmEnv, fetchImpl: Fetch, messages: ChatMessage[], now: number, opts: CallOpts): Promise<T> {
  if (!env.DEEPSEEK_API_KEY) throw new LlmError('not_configured');
  if (await spent(db, env, now)) throw new LlmError('budget');
  const model = env.RAFIQ_MODEL ?? DEFAULT_MODEL;
  const started = Date.now();
  let res: Response;
  try {
    res = await fetchImpl(`${(env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.DEEPSEEK_API_KEY}` },
      body: JSON.stringify({ model, messages, response_format: { type: 'json_object' }, max_tokens: opts.maxTokens ?? 700, thinking: { type: 'disabled' }, temperature: 0.3 }),
    });
  } catch {
    throw new LlmError('upstream');
  }
  if (!res.ok) throw new LlmError('upstream');
  const out = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: Usage };
  let parsed: T;
  try {
    parsed = JSON.parse(out.choices?.[0]?.message?.content ?? '') as T;
  } catch {
    await record(db, now, model, out.usage, opts, Date.now() - started, false);
    throw new LlmError('bad_output');
  }
  await record(db, now, model, out.usage, opts, Date.now() - started, true);
  return parsed;
}
