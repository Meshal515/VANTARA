/**
 * نظام تغطية المشاهدة الموحّد (Section 09):
 *   - عتبة الاكتمال: 80% (COMPLETION_THRESHOLD = 0.80) موحّدة بين الأنمي والسينما والمنصات.
 *   - اتحاد الفترات المشاهَدة فعليًا + فترات التخطي الرسمي للمقدمة والنهاية (AniSkip / زر التخطي الرسمي).
 *   - التقديم اليدوي (seek) لا يُحتسب مشاهدة، وتكرار مشاهدة الجزء نفسه أو تداخله لا يضاعف التغطية.
 *   - تخزين محلي محدود (حتى 200 مدخل) لاستكمال التغطية عند إعادة فتح الحلقة.
 */

export const COMPLETION_THRESHOLD = 0.80;
const COVERAGE_KEY = 'vantara.watch.coverage.v1';
const MAX_STORED = 200;

function mergeRanges(list) {
  const valid = list
    .filter((r) => r && Number.isFinite(r.from) && Number.isFinite(r.to) && r.from >= 0 && r.to > r.from)
    .map((r) => ({ from: Math.round(r.from), to: Math.round(r.to) }))
    .sort((a, b) => a.from - b.from);
  const out = [];
  for (const r of valid) {
    const last = out[out.length - 1];
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else out.push({ from: r.from, to: r.to });
  }
  return out;
}

export function createWatchedRanges(initial = []) {
  let ranges = mergeRanges(Array.isArray(initial) ? initial : []);
  let lastPosition = null;
  let lastPlaying = false;

  const add = (from, to) => {
    const start = Math.max(0, Number(from) || 0);
    const end = Number(to) || 0;
    if (end <= start) return;
    ranges = mergeRanges([...ranges, { from: start, to: end }]);
  };

  return {
    sample(positionMs, playing) {
      const pos = Math.max(0, Number(positionMs) || 0);
      if (lastPlaying && lastPosition !== null && pos > lastPosition) {
        add(lastPosition, pos);
      }
      lastPosition = pos;
      lastPlaying = Boolean(playing);
    },
    seek(oldPositionMs, newPositionMs, playing) {
      this.sample(oldPositionMs, false);
      lastPosition = Math.max(0, Number(newPositionMs) || 0);
      lastPlaying = Boolean(playing);
    },
    creditOfficialSkip(fromMs, toMs) {
      add(fromMs, toMs);
    },
    snapshot() {
      return ranges.map((r) => ({ from: r.from, to: r.to }));
    },
    ratio(durationMs) {
      const d = Number(durationMs) || 0;
      if (d <= 0) return 0;
      let covered = 0;
      for (const r of ranges) covered += Math.max(0, Math.min(r.to, d) - r.from);
      return Math.max(0, Math.min(1, covered / d));
    },
    isCompleted(durationMs) {
      return this.ratio(durationMs) >= COMPLETION_THRESHOLD;
    },
  };
}

export function loadCoverageRanges(key, storage = globalThis.localStorage) {
  if (!key || !storage) return [];
  try {
    const all = JSON.parse(storage.getItem(COVERAGE_KEY) || '{}');
    const entry = all?.[key];
    return Array.isArray(entry?.ranges) ? entry.ranges : [];
  } catch {
    return [];
  }
}

export function saveCoverageRanges(key, ranges, storage = globalThis.localStorage, now = Date.now()) {
  if (!key || !storage) return;
  try {
    const all = JSON.parse(storage.getItem(COVERAGE_KEY) || '{}') || {};
    all[key] = { at: now, ranges: mergeRanges(ranges) };
    const keys = Object.keys(all);
    if (keys.length > MAX_STORED) {
      keys.sort((a, b) => (all[a]?.at ?? 0) - (all[b]?.at ?? 0));
      for (const k of keys.slice(0, keys.length - MAX_STORED)) delete all[k];
    }
    storage.setItem(COVERAGE_KEY, JSON.stringify(all));
  } catch { /* تخزين ممتلئ أو محجوب */ }
}
