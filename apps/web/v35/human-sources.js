/**
 * مصادر طلب موقعها تحققًا بيد إنسان أثناء بحث عمل (أنمي أو سينما): زر «تحقّق من …» لكل واحد في ورقة السيرفرات. لا يُفتح شيء
 * إلا بضغطة، والإلغاء لا يعيد الفتح. وبعد نجاح التحقق، من هنا أو من أي شاشة، يُسأل ذلك المصدر وحده عن العمل من جديد.
 */
import { onSourceVerified, verificationCovers } from '../lib/source-verification.js';

/** بحث في مصادر بعينها: المحرك يقبل «عدا»، فيُستثنى غيرها. يقف عند أول اسم أعطى مطابقة. `take(items)` يعيد true إن طابق شيء. */
export async function searchOnly(engine, { queries, content, ids, take, onHuman }) {
  const exclude = ((await engine.sources()) ?? []).map((s) => s.id).filter((id) => !ids.includes(id));
  for (const query of queries) {
    let matched = false;
    await engine.searchStream(query, content, (hit) => {
      if (!ids.includes(hit.sourceId)) return;
      if (hit.needsHuman) onHuman(hit.sourceId);
      if (hit.items?.length && take(hit.items)) matched = true;
    }, { exclude }).done;
    if (matched) return true;
  }
  return false;
}

/** @param {{ engine: object, el: Function, button: Function, linkClass: string, toast: Function, nameOf: (id: string) => string, ask: (ids: string[]) => Promise<unknown> }} o */
export function createHumanSources({ engine, el, button, linkClass, toast, nameOf, ask }) {
  const waiting = new Set();
  const blocked = new Set(); // موقعها محجوب على هذه الشبكة: صفحة التحقق لا تُفتح مهما ضُغط، فالزر يعيد السؤال
  const hosts = new Set();
  let busy = null;
  const paint = () => {
    for (const host of hosts) {
      host.hidden = !waiting.size;
      host.replaceChildren(...[...waiting].map((id) => {
        const b = button(linkClass, '', () => void press(id));
        b.textContent = busy === id ? 'جارٍ التحقق…' : `${blocked.has(id) ? 'أعد المحاولة مع' : 'تحقّق من'} ${nameOf(id) ?? id}`; // اسم المصدر من إضافته: نص لا HTML
        b.disabled = busy !== null;
        return b;
      }));
    }
  };
  const again = (ids) => {
    const mine = ids.filter((id) => waiting.delete(id));
    for (const id of mine) blocked.delete(id);
    paint();
    if (mine.length) void Promise.resolve(ask(mine)).catch(() => { for (const id of mine) waiting.add(id); paint(); });
  };
  async function press(id) {
    if (busy !== null) return false;
    if (blocked.delete(id)) { again([id]); return false; }
    busy = id;
    paint();
    const out = await engine.verify(id).catch((error) => ({ ok: false, error: String(error?.message ?? error) }));
    busy = null;
    // منصة لا تعلن التحقق بحدث: النجاح نفسه هو الإشارة. وإن أُعلن قبلها فقد خرج المصدر من القائمة
    if (out?.ok) { again([id]); return true; }
    if (out?.reason === 'network_blocked') blocked.add(id);
    paint();
    toast(out?.error ?? 'لم يكتمل التحقق. يمكنك المحاولة من جديد.');
    return false;
  }
  const stop = onSourceVerified(async (event) => {
    if (!waiting.size) return;
    const list = await Promise.resolve(engine.sources()).catch(() => null) ?? [];
    again([...waiting].filter((id) => {
      const s = list.find((x) => x.id === id);
      const own = [s?.domain, ...(s?.domains ?? [])].map((d) => { try { return new URL(/^https?:/i.test(d) ? d : `https://${d}`).hostname; } catch { return null; } }).filter(Boolean);
      return verificationCovers(event, { sourceId: id, hosts: own });
    }));
  });
  return {
    press,
    note(id) { if (id && !waiting.has(id)) { waiting.add(id); paint(); } },
    /** عمل آخر فُتح: ما طلبه بحث السابق لا يخصه. */
    clear() { waiting.clear(); blocked.clear(); paint(); },
    list: () => [...waiting],
    refresh: paint,
    /** مكان الأزرار في ورقة مفتوحة، مخفي ما دام لا مصدر ينتظر. `release` مع إغلاقها. */
    mount() {
      const host = el('div', 'ss-human');
      hosts.add(host);
      paint();
      return { host, release: () => hosts.delete(host) };
    },
    destroy() { stop(); waiting.clear(); hosts.clear(); },
  };
}
