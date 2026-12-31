/**
 * من يرى إحصائياتك (المالك، 31 ديسمبر 2026: «خصوصية بحتة، وتقدر تخلي اللي تبيه»). الحكم في الخادم (privacy-policy.ts)؛ هنا قراءة
 * الاختيار وكتابته بشكل واحد. الإعداد القديم `shareInsights` يُكتب معه دائمًا: خادم لم يُحدَّث أو تطبيق أقدم لا يفتح ما أُغلق.
 */
export const AUDIENCES = Object.freeze(['none', 'some', 'all']);
export const MAX_VIEWERS = 50;

const names = (list) => [...new Set((Array.isArray(list) ? list : []).filter((v) => typeof v === 'string' && v))].slice(0, MAX_VIEWERS);

/** اختياره الآن: `{ audience, viewers }`. */
export function insightChoice(settings = {}) {
  const chosen = settings.insightAudience, open = settings.shareInsights === true;
  const audience = chosen === 'some' || chosen === 'none' ? chosen : open ? 'all' : 'none';
  return { audience, viewers: names(settings.insightViewers) };
}
/** الحقول التي تُحفظ لاختيار جديد. الأسماء تبقى محفوظة حين يغلقها أو يفتحها للكل، فيرجع إليها بضغطة. */
export function insightFields(audience, viewers = null) {
  if (!AUDIENCES.includes(audience)) throw new Error('unknown_audience');
  return { insightAudience: audience, shareInsights: audience === 'all', ...(viewers && { insightViewers: names(viewers) }) };
}
/** مفاتيح أقدم (الختم في الملف، صفحة الخصوصية) تكتب `shareInsights` وحده: يُكتب معه الجديد، فلا يبقى مغلقًا وهو يقول مفتوحًا. */
export const withInsightAudience = (fields) => ('shareInsights' in fields && !('insightAudience' in fields) ? { ...fields, insightAudience: fields.shareInsights === true ? 'all' : 'none' } : fields);
/** مجموع ساعاته في دائرة الخادم: يراه الأعضاء بلا أعماله، إلا إن أقفله. */
export const totalShown = (settings = {}) => settings.privateAll !== true && settings.insightTotal !== false;
export const totalFields = (on) => ({ insightTotal: on !== false });
