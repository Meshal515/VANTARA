/** صفحات الضبط: كل صفحة بأقسامها، والقيم نفسها من prefs. صفحة جديدة تُضاف هنا وتعريفاتها في ملفها. */
import './languages.js';

export const TUNE_PAGES = Object.freeze({
  languages: { title: 'اللغات', sections: [{ id: 'anime', tab: 'الأنمي' }, { id: 'cinema', tab: 'السينما' }, { id: 'subs' }, { id: 'ask' }] },
});
export const isTune = (id) => Object.hasOwn(TUNE_PAGES, id ?? '');
