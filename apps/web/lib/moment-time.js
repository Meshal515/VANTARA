/** وقت اللحظة ومداها من عنوانها. نقية بلا استيراد: يقرؤها القسمان والمحادثة ونافذة أدوات مشغّل ويندوز. */

/** «12:10» من الملّي ثانية. */
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** عنوان اللحظة في المجلس، ومنه تُقرأ بدايتها عند صديقك. */
export const momentLabel = (episode, startMs, endMs) => `الحلقة ${episode} · ${clock(startMs)}–${clock(endMs)}`;

/** مدى اللحظة كاملًا من عنوانها («· 12:10–12:30») لـ«شاهد اللقطة»، أو null. */
export function momentRange(label) {
  const m = /·\s*(\d+(?::\d{2}){1,2})\s*[–-]\s*(\d+(?::\d{2}){1,2})/.exec(String(label ?? ''));
  if (!m) return null;
  const ms = (t) => t.split(':').reduce((acc, part) => acc * 60 + Number(part), 0) * 1000;
  const startMs = ms(m[1]);
  const endMs = ms(m[2]);
  return endMs > startMs ? { startMs, endMs } : null;
}

export function momentStart(label) {
  const m = /·\s*(\d+(?::\d{2}){1,2})\s*[–-]/.exec(String(label ?? ''));
  if (!m) return null;
  return m[1].split(':').reduce((acc, part) => acc * 60 + Number(part), 0) * 1000;
}
