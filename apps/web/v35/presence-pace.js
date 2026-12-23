/**
 * إيقاع سؤال الحضور في الأصدقاء والمجلس. كل سؤال طلب يقرأ من قاعدة الخادم (باقة Cloudflare المجانية محدودة)،
 * فالشاشة المتروكة مفتوحة لا تسأل كل ثوانٍ: وأنت تلمس بإيقاعها الأصلي، وبعد دقيقة بلا لمس كل 25 ث، وبعد خمس
 * كل دقيقة. أول لمسة بعد الهدوء تسأل فورًا، فلا ترى وجوهًا قديمة.
 */
export const presenceGap = (every, idleMs) => (idleMs < 60_000 ? every : idleMs < 5 * 60_000 ? Math.max(every, 25_000) : Math.max(every, 60_000));

const TOUCH = ['pointerdown', 'keydown', 'touchmove', 'wheel'];

export function createPresencePace({ every, ask, now = () => Date.now() }) {
  let timer = null;
  let touched = 0;
  let asked = 0;
  const run = () => { asked = now(); void ask(); };
  const onTouch = () => {
    const calm = presenceGap(every, now() - touched) > every;
    touched = now();
    if (calm) run();
  };
  function stop() {
    clearInterval(timer);
    timer = null;
    for (const type of TOUCH) globalThis.document?.removeEventListener?.(type, onTouch, true);
  }
  return {
    start() {
      stop();
      touched = asked = now();
      for (const type of TOUCH) globalThis.document?.addEventListener?.(type, onTouch, { capture: true, passive: true });
      timer = setInterval(() => { if (now() - asked >= presenceGap(every, now() - touched) - 50) run(); }, every);
    },
    stop,
  };
}
