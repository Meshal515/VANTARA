// بانل التحديث داخل WebView الحقيقي (30 ديسمبر): البانل بوحدته وأساليبه، واللمس وزر الرجوع من النظام نفسه.
// التنزيل محاكى: تثبيت نسخة حقيقية فوق نسخة الرحلة يقفل التطبيق على بقية الرحلات.

export async function mountUpdate() {
  const { openUpdatePanel } = await import('/lib/update-panel.js');
  const state = window.__update = { started: 0, later: 0, ui: null };
  openUpdatePanel({
    version: '9.9.9', current: '0.0.1', size: 60 * 1_048_576,
    notes: ['الأصدقاء من جديد: المحادثات والنشاط في مكان واحد', 'ترشيح أوضح: لشخص أو لمجموعة', 'إصلاحات'],
    onLater: () => { state.later += 1; },
    start: (ui) => { state.started += 1; state.ui = ui; },
  });
  await new Promise((r) => setTimeout(r, 700));
}

/** تنزيل بسرعة معلومة: 3 ميجا كل 250ms = 12 ميجا/ث. */
export async function downloadHalf() {
  const total = 60 * 1_048_576;
  for (let i = 1; i <= 10; i += 1) {
    window.__update.ui.progress(i / 20, { received: (total * i) / 20, total });
    await new Promise((r) => setTimeout(r, 250));
  }
}

export function failDownload() { window.__update.ui.idle('انقطع النت'); }

export function readUpdate() {
  const root = document.querySelector('.vup');
  const box = (n) => { const r = n?.getBoundingClientRect(); return r?.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, height: Math.round(r.height), bottom: Math.round(r.bottom) } : null; };
  /** ظاهر حقًا: داخل الشاشة، ووسطه لا يغطيه غيره. */
  const seen = (n) => { const b = box(n); const top = b && document.elementFromPoint(b.x, b.y); return Boolean(top && (top === n || n.contains(top))); };
  const go = root?.querySelector('.vup__go'), later = root?.querySelector('.vup__later');
  const { started = 0, later: postponed = 0 } = window.__update ?? {};
  return {
    dpr: devicePixelRatio, inset: Math.max(0, screen.height - innerHeight), height: innerHeight,
    open: seen(root?.querySelector('.vup__title')), notes: [...(root?.querySelectorAll('.vup__notes b') ?? [])].filter(seen).length,
    go: box(go), goSeen: seen(go), label: go?.textContent ?? null, later: box(later), laterSeen: seen(later), laterText: later?.textContent ?? null,
    stats: [...(root?.querySelectorAll('.vup__stats dd') ?? [])].filter(seen).map((n) => n.textContent),
    say: root?.querySelector('.vup__say:not([hidden])')?.textContent ?? null, started, postponed,
  };
}
