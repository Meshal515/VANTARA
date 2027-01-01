/**
 * JSON.stringify على دفعات: ما تعيده مجموعًا هو نص JSON.stringify نفسه حرفًا بحرف.
 *
 * نسخة حساب كبيرة (نحو 2.5 مليون حرف) في نداء واحد تحبس خيط الواجهة مرتين: تحويلها هنا، وتحليلها في الجهة الأصلية. هنا لا يُحوَّل
 * إلا جزء بحجم `size` ثم يعود الخيط لصاحبه. والجزء يقف عند حد صف أو مفتاح، فلا ينقسم حرف من خانتين بين جزأين.
 */
const WIDE = 24;
const plain = (v) => v !== null && typeof v === 'object' && typeof v.toJSON !== 'function';
/** يُنزل إليه: أعلى ثلاث طبقات (السجل، جداوله، صفوفها)، وما اتسع بعدها. وما عداه يُحوَّل مرة واحدة. */
const opens = (v, depth) => plain(v) && (depth < 3 || (Array.isArray(v) ? v.length : Object.keys(v).length) > WIDE);

function* tokens(value, depth) {
  if (!opens(value, depth)) { yield JSON.stringify(value); return; }
  const list = Array.isArray(value);
  yield list ? '[' : '{';
  let first = true;
  for (const key of Object.keys(list ? Array.from(value) : value)) {
    const item = value[key];
    const gone = item === undefined || typeof item === 'function' || typeof item === 'symbol';
    if (gone && !list) continue;
    const lead = `${first ? '' : ','}${list ? '' : `${JSON.stringify(key)}:`}`;
    first = false;
    if (gone) yield `${lead}null`;
    else if (opens(item, depth + 1)) { yield lead; yield* tokens(item, depth + 1); } else yield lead + JSON.stringify(item);
  }
  yield list ? ']' : '}';
}

export function* jsonParts(value, size = 48_000) {
  let out = '';
  for (const token of tokens(value, 0)) {
    out += token;
    if (out.length >= size) { yield out; out = ''; }
  }
  if (out) yield out;
}
