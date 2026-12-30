/**
 * جسر Capacitor يحفظ دالة كل مستمع ولا يحذفها بعد `remove()`، ويحفظها مرة ثانية مع نداء الإزالة نفسه (native-bridge.js،
 * `callbacks`). فكل ما تمسكه الدالة يبقى حتى إغلاق التطبيق: قشرة حساب بُدّل كاملة، ونتائج كل بحث.
 * هنا يحفظ الجسر وسيطًا فارغًا، والدالة تُترك عند الإزالة. يُستورد في app.js قبل أي مستمع، فيشمل كل الإضافات.
 */
export function releaseRemovedListeners(cap = globalThis.Capacitor) {
  if (typeof cap?.addListener !== 'function' || cap.addListener.releases) return;
  const add = cap.addListener;
  cap.addListener = (plugin, event, callback) => {
    const slot = { callback };
    const handle = add(plugin, event, (data, error) => slot.callback?.(data, error));
    return { ...handle, remove: () => { slot.callback = null; return handle.remove(); } };
  };
  cap.addListener.releases = true;
}

releaseRemovedListeners();
