/**
 * شاشة التحديث الإجباري — VANTARA (Android وWindows).
 *
 * السياسة المعتمدة: التحديث الإجباري = نادر جدًا، و98% من التحديثات يدوية
 * من «الإعدادات ← تحديث التطبيق». لا تُستخدم هذه الشاشة إلا في القطوع الحرجة النادرة.
 *
 * تصميم أوبسيديان أحادي اللون بلا شروح: شعار VANTARA + «حدّث VANTARA» + رقم الإصدار + زر «تحديث» مع شريط تقدم حقيقي.
 * تستفيد من نظام التحديث الموجود (updater.js لأندرويد وupdate-check.js لويندوز) دون تكرار.
 * في الوضع الحقيقي (غير المعاينة): لا إغلاق، لا رجوع، وكل ما خلفها معطّل (`inert`) مع حارس DOM.
 */

import { APK_ERRORS, activateStaged, canInstall, findUpdate, installApk, stageWeb } from './updater.js';

export const LATEST_RELEASE_URL = 'https://github.com/Meshal515/VANTARA/releases/latest';

let activeOverlay = null;
/** رد 426 يفتح الشاشة بلا هدف، ثم يصل فحص التحديث بالهدف الفعلي أو بإصدار أحدث: الزر ينفّذ آخر ما عُرف. */
let activeRetarget = null;
let activeObserver = null;
let backListener = null;
let activeResumeListener = null;
let activeResumeDoc = null;
let activeKeydownCleanup = null;

function clearResumeListener() {
  if (activeResumeListener && activeResumeDoc) {
    try { activeResumeDoc.removeEventListener('visibilitychange', activeResumeListener); } catch { /* ignore */ }
  }
  activeResumeListener = null;
  activeResumeDoc = null;
}

function setBackgroundInert(doc, overlay, inert) {
  for (const child of [...doc.body.children]) {
    if (child === overlay) continue;
    try {
      if (inert) {
        if (!child.hasAttribute('inert')) {
          child.setAttribute('inert', '');
          child.dataset.vfuInert = '1';
        }
      } else if (child.dataset.vfuInert === '1') {
        child.removeAttribute('inert');
        delete child.dataset.vfuInert;
      }
    } catch { /* ignore */ }
  }
}

/**
 * يعرض شاشة التحديث الإجباري.
 * @param {{
 *   version?: string|null,
 *   apk?: object|null,
 *   desktop?: object|null,
 *   updateUrl?: string|null,
 *   preview?: boolean,
 *   doc?: Document,
 * }} opts
 */
export function showForceUpdate({
  version = null,
  apk = null,
  desktop = null,
  updateUrl = LATEST_RELEASE_URL,
  preview = false,
  doc = globalThis.document,
} = {}) {
  if (!doc?.body) return null;
  if (activeOverlay?.isConnected) {
    activeRetarget?.({ apk, desktop, updateUrl });
    if (version) {
      const pill = activeOverlay.querySelector('.vfu__ver');
      if (pill) { pill.textContent = version; pill.hidden = false; }
    }
    return activeOverlay;
  }

  const root = doc.createElement('div');
  root.className = 'vfu';
  root.dataset.vfu = preview ? 'preview' : 'required';
  root.setAttribute('role', 'alertdialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'vfuTitle');
  root.dir = 'rtl';

  const card = doc.createElement('div');
  card.className = 'vfu__card';

  const mark = doc.createElement('div');
  mark.className = 'vfu__mark';
  const img = doc.createElement('img');
  img.src = '/icons/logo-mark.png';
  img.alt = 'VANTARA';
  img.width = 48;
  img.height = 48;
  mark.append(img);

  const title = doc.createElement('h1');
  title.id = 'vfuTitle';
  title.className = 'vfu__title';
  title.textContent = 'حدّث VANTARA';

  const ver = doc.createElement('span');
  ver.className = 'vfu__ver';
  const displayVer = version || apk?.version || desktop?.version || '';
  if (displayVer) ver.textContent = displayVer;
  else ver.hidden = true;

  const progressWrap = doc.createElement('div');
  progressWrap.className = 'vfu__prog';
  progressWrap.hidden = true;
  const progressPct = doc.createElement('span');
  progressPct.className = 'vfu__prog-pct';
  progressPct.textContent = '0%';
  const progressTrack = doc.createElement('div');
  progressTrack.className = 'vfu__prog-track';
  const progressFill = doc.createElement('div');
  progressFill.className = 'vfu__prog-fill';
  progressTrack.append(progressFill);
  progressWrap.append(progressPct, progressTrack);

  const note = doc.createElement('p');
  note.className = 'vfu__note';
  note.hidden = true;

  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'vfu__btn';
  btn.textContent = 'تحديث';

  const setProgress = (ratio) => {
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    btn.hidden = true;
    progressWrap.hidden = false;
    progressFill.style.width = `${pct}%`;
    progressPct.textContent = `${pct}%`;
  };
  const setStatus = (text) => {
    if (text) { note.textContent = text; note.hidden = false; }
    else { note.textContent = ''; note.hidden = true; }
  };
  const resetButton = (label = 'تحديث') => {
    btn.hidden = false;
    btn.disabled = false;
    btn.textContent = label;
    progressWrap.hidden = true;
  };

  activeRetarget = (next) => {
    apk = next.apk ?? apk;
    desktop = next.desktop ?? desktop;
    if (next.updateUrl && next.updateUrl !== LATEST_RELEASE_URL) updateUrl = next.updateUrl;
  };
  let busy = false;
  btn.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    setStatus('');

    if (preview) {
      setProgress(0);
      for (let i = 1; i <= 10; i += 1) {
        setProgress(i * 0.1);
        await new Promise((r) => setTimeout(r, 110));
      }
      progressPct.textContent = 'جاهز للتثبيت';
      await new Promise((r) => setTimeout(r, 700));
      resetButton('تحديث');
      busy = false;
      return;
    }

    try {
      // 1) Windows (Electron): نفس نظام update-check.js الموجود
      const bridge = globalThis.VantaraDesktop;
      if (bridge?.requestResource) {
        setProgress(0);
        let target = desktop;
        if (!target && globalThis.VantaraDesktopUpdates?.check) {
          const checked = await globalThis.VantaraDesktopUpdates.check({ force: true }).catch(() => null);
          target = checked?.update ?? null;
        }
        if (target && bridge.downloadUpdate) {
          if (target.version) { ver.textContent = target.version; ver.hidden = false; }
          const off = bridge.onEvent?.((e) => {
            if (e?.type === 'update/progress' && e.total > 0) setProgress(e.received / e.total);
          });
          try {
            const res = await bridge.downloadUpdate(target);
            if (res?.ready && bridge.applyUpdate) {
              setProgress(1);
              progressPct.textContent = 'جارٍ التثبيت…';
              await bridge.applyUpdate();
              return;
            }
          } finally {
            off?.();
          }
        }
        const url = target?.url || updateUrl || LATEST_RELEASE_URL;
        if (bridge.openUpdatePage) await bridge.openUpdatePage({ url });
        resetButton('تحديث');
        busy = false;
        return;
      }

      // 2) Android (Capacitor): نفس نظام updater.js الموجود (تحديث واجهة OTA أو APK داخل التطبيق)
      const nativeUpdater = globalThis.Capacitor?.Plugins?.AppUpdate;
      if (nativeUpdater) {
        setProgress(0);
        let target = apk;
        let found = null;
        if (!target) {
          found = await findUpdate({ force: true }).catch(() => null);
          target = found?.apk ?? null;
        }
        // إذا كان التحديث للواجهة فقط (نفس البصمة الأصلية): نزّل وفعّل داخل التطبيق فورًا بلا فتح المتصفح
        if (!target && found?.web) {
          if (found.web.version) { ver.textContent = found.web.version; ver.hidden = false; }
          setProgress(0.35);
          const staged = await stageWeb(found.web);
          if (staged) {
            setProgress(1);
            progressPct.textContent = 'جارٍ التحديث…';
            await activateStaged();
            return;
          }
        } else if (!target && found?.device?.staged) {
          setProgress(1);
          progressPct.textContent = 'جارٍ التحديث…';
          await activateStaged();
          return;
        }
        if (target) {
          if (target.version) { ver.textContent = target.version; ver.hidden = false; }
          const out = await installApk(target, {
            onProgress: (p) => setProgress(p),
            onResult: (status) => {
              busy = false;
              if (status === 'cancelled') { setStatus(''); resetButton('تحديث'); }
              else if (status !== 'success') { setStatus('أعد المحاولة'); resetButton('تحديث'); }
            },
          });
          if (out.needsPermission) {
            busy = false;
            setStatus('اسمح بالتثبيت ثم ارجع');
            resetButton('تحديث');
            clearResumeListener();
            const resume = async () => {
              if (doc.visibilityState !== 'visible') return;
              clearResumeListener();
              if ((await canInstall()) && root.isConnected) btn.click();
            };
            activeResumeListener = resume;
            activeResumeDoc = doc;
            doc.addEventListener('visibilitychange', resume);
            return;
          }
          if (out.error) {
            busy = false;
            setStatus(APK_ERRORS[out.error] || 'أعد المحاولة');
            resetButton('تحديث');
            return;
          }
          setProgress(1);
          progressPct.textContent = 'جارٍ التثبيت…';
          busy = false;
          return;
        }
      }

      // 3) Fallback: فتح صفحة أحدث إصدار رسمي
      globalThis.open?.(updateUrl || LATEST_RELEASE_URL, '_blank', 'noopener');
      resetButton('تحديث');
    } catch {
      setStatus('أعد المحاولة');
      resetButton('تحديث');
    } finally {
      busy = false;
    }
  });

  card.append(mark, title, ver, progressWrap, note, btn);
  root.append(card);

  // إغلاق المعاينة في Debug فقط — غير موجود نهائيًا في التحديث الإجباري الحقيقي
  const cleanup = () => {
    clearResumeListener();
    activeObserver?.disconnect();
    activeObserver = null;
    backListener?.remove?.();
    backListener = null;
    activeKeydownCleanup?.();
    activeKeydownCleanup = null;
    setBackgroundInert(doc, root, false);
    doc.documentElement.style.overflow = '';
    root.remove();
    if (activeOverlay === root) activeOverlay = null;
  };

  if (preview) {
    const closePreview = doc.createElement('button');
    closePreview.type = 'button';
    closePreview.className = 'vfu__preview-close';
    closePreview.textContent = 'إغلاق المعاينة';
    closePreview.addEventListener('click', cleanup);
    root.append(closePreview);
  }

  const blockKeys = (e) => {
    if (preview) return;
    if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  activeOverlay = root;
  doc.documentElement.style.overflow = 'hidden';
  doc.body.append(root);
  setBackgroundInert(doc, root, true);
  doc.addEventListener('keydown', blockKeys, true);
  activeKeydownCleanup = () => {
    try { doc.removeEventListener('keydown', blockKeys, true); } catch { /* ignore */ }
  };

  if (!preview) {
    // منع زر الرجوع في أندرويد (Capacitor App plugin)
    try {
      const capApp = globalThis.Capacitor?.Plugins?.App;
      if (capApp?.addListener) {
        Promise.resolve(capApp.addListener('backButton', () => {})).then((h) => {
          if (activeOverlay === root) backListener = h;
          else h?.remove?.();
        }).catch(() => {});
      }
    } catch { /* ignore */ }

    // حارس يمنع إزالة شاشة التحديث الإجباري من الـDOM
    if (typeof MutationObserver !== 'undefined') {
      activeObserver = new MutationObserver(() => {
        if (!root.isConnected && activeOverlay === root) {
          doc.body.append(root);
          setBackgroundInert(doc, root, true);
        }
      });
      activeObserver.observe(doc.body, { childList: true });
    }
  }

  btn.focus?.();
  return root;
}

export function isForceUpdateActive() {
  return Boolean(activeOverlay?.isConnected);
}

/** للاختبارات فقط. */
export function _resetForceUpdateForTests() {
  clearResumeListener();
  activeObserver?.disconnect();
  activeObserver = null;
  backListener?.remove?.();
  backListener = null;
  activeKeydownCleanup?.();
  activeKeydownCleanup = null;
  if (activeOverlay) {
    try {
      setBackgroundInert(activeOverlay.ownerDocument, activeOverlay, false);
      activeOverlay.ownerDocument.documentElement.style.overflow = '';
    } catch { /* ignore */ }
    activeOverlay.remove();
  }
  activeOverlay = null;
}
