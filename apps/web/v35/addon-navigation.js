import { withPhaseDeadline } from '../lib/anime-engine.js';

/** Source opening owns one cancellable lookup, shared across native/runtime hand-off. */
export function createAddonNavigation() {
  let current = null;
  const cancel = () => { current?.cancel(); current = null; };
  return {
    cancel,
    begin() {
      cancel();
      const controller = new AbortController();
      const error = Object.assign(new Error('انتهت مهلة فتح المصدر. أعد المحاولة.'), { code: 'ADDON_TOTAL_TIMEOUT' });
      const timer = setTimeout(() => controller.abort(error), 40_000);
      const check = () => { if (controller.signal.aborted) throw controller.signal.reason; };
      const operation = {
        signal: controller.signal,
        async wait(work, code = 'ADDON_STAGE_TIMEOUT') {
          check();
          try {
            const result = await withPhaseDeadline(Promise.resolve().then(() => { check(); return work(controller.signal); }), 15_000, code, { signal: controller.signal });
            check();
            return result;
          } catch (failure) {
            const reason = controller.signal.aborted ? controller.signal.reason : failure;
            controller.abort(reason);
            clearTimeout(timer);
            throw reason;
          }
        },
        finish() { clearTimeout(timer); },
        cancel() { clearTimeout(timer); controller.abort(new DOMException('ألغي فتح المصدر', 'AbortError')); },
      };
      current = operation;
      return operation;
    },
  };
}

/** A mixed cinema catalogue can omit type; let the person choose without inventing metadata. */
export function promptSourceWorkType(work, addon, { el, openSheet, closeSheet, sheetItem, active, onChoose }) {
  if (work.type || !addon.contentTypes.includes('movie') || !addon.contentTypes.includes('series')) return false;
  let selected = false;
  openSheet(body => {
    body.append(el('h3', null, 'اختر نوع العمل'), el('p', 'work-meta', 'المصدر لم يحدد نوع هذا العمل. كيف تريد فتحه؟'));
    for (const [type, label, icon] of [['movie', 'فيلم', 'film'], ['series', 'مسلسل', 'layers']]) {
      body.append(sheetItem(icon, label, () => {
        if (selected || !active()) return;
        selected = true;
        closeSheet();
        void onChoose({ ...work, type });
      }));
    }
  });
  return true;
}
