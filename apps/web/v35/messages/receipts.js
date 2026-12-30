/** «وصلت» و«رآها» للترشيحات والفريمات: مرة لكل حالة، والخادم يتجاهل المكرر. رؤيتها تقرأ إشعارها أيضًا. */
export function createReceipts({ sync }) {
  const me = () => sync.user?.userId;
  const acked = new Set();
  function acknowledge(kind, id, seen) {
    const row = sync.rows(kind === 'frame' ? 'frames' : 'recommendations', (r) => r.id === id)[0];
    if (!row || row.from_id === me() || row._pending) return;
    const mine = sync.rows('majlis_receipts', (r) => r.target_kind === kind && r.target_id === id && r.user_id === me())[0];
    const key = `${kind}/${id}/${seen ? 's' : 'd'}`;
    if ((seen ? mine?.seen_at : mine) || acked.has(key)) return;
    acked.add(key);
    sync.enqueue('majlis.receipt', { targetKind: kind, targetId: id, seen });
    const note = seen && sync.rows('notifications', (n) => n.id === `${id}:${me()}` && !n.read)[0];
    if (note) sync.enqueue('notification.read', { id: note.id });
  }
  const delivered = () => {
    for (const f of sync.rows('frames', (x) => x.from_id !== me())) acknowledge('frame', f.id, false);
    for (const r of sync.rows('recommendations', (x) => x.from_id !== me())) acknowledge('rec', r.id, false);
  };
  return { delivered, markSeen: (kind, id) => acknowledge(kind, id, true), onChange(tables) { if (tables.includes('frames') || tables.includes('recommendations')) delivered(); } };
}
