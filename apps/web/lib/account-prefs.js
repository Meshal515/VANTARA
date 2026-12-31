/** ضبط الحساب في إعداداته المتزامنة (`settings.patch`): حقل لكل ضبط، فجهازان يغيّران ضبطين لا يمسح أحدهما الآخر. */
const FIELD = (id) => `t_${id.replaceAll('.', '_')}`;

/** @param {{ id: string, row: () => { data?: string }|null, patch: (fields: object) => void, ids: string[] }} o */
export function accountPrefs({ id, row, patch, ids }) {
  const back = new Map(ids.map((x) => [FIELD(x), x]));
  let raw = null, values = {};
  return {
    id,
    read() {
      const data = row()?.data ?? '{}';
      if (data === raw) return values;
      raw = data;
      try { values = Object.fromEntries(Object.entries(JSON.parse(data) ?? {}).filter(([k]) => back.has(k)).map(([k, v]) => [back.get(k), v])); } catch { values = {}; }
      return values;
    },
    // الرجوع للافتراضي null: قيمة ليست من نوع أي ضبط، فتُقرأ كأنها غير موجودة
    write(change) { patch(Object.fromEntries(Object.entries(change).map(([k, v]) => [FIELD(k), v ?? null]))); },
  };
}
