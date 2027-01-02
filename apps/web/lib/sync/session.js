// Extracted from sync.js (createSync) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

/** جداول المحادثات الخاصة (الهجرة 0078): عرفها الخادم والتطبيق بعد بقية الجداول. */
const CONVERSATION_TABLES = ['conversations', 'conversation_members', 'conversation_messages', 'conversation_keys', 'conversation_reactions', 'conversation_reads', 'message_identities'];

export function createSyncSession(ctx) {
  const { CURSOR_KEY, KEYS, MAX_MIRROR_AUDIT_PAGES, MIRROR_AUDIT_INTERVAL_MS, MIRROR_AUDIT_KEY, consumePairingUrl, pull, request, writeJson } = ctx;
  // live: auditCompletion, auditFailure, auditRetry, auditingMirror, commitMirror, completeAudit, cursor, dataOwner, disposed, emit, landing, lastAudit, lastError, lastSyncAt, mirror, nextAuditAttemptAt, persistMirror, refreshOverlay, sessionGeneration, token, user, valuesCache, writeLocalCache

  async function consumePairingFromUrl() {
    if (typeof location === 'undefined') return;
    const url = new URL(location.href);
    if (!url.searchParams.has('pair')) return;

    try {
      await consumePairingUrl(url.href);
    } catch {
      // رمز مستهلك/منتهي لا يعني أن الخادم ساقط. نكمل إلى قائمة الحسابات؛
      // إن كان الجهاز غير موثوق فعلًا فمحاولة الدخول نفسها ستطلب pairing جديدًا.
    } finally {
      // لا نترك ?pair= معطوبًا في العنوان وإلا يعيد كل reload نفس الفشل.
      url.searchParams.delete('pair');
      if (typeof history !== 'undefined') {
        history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
  }

  // ‹2› stateful statements in between stay in sync.js
  /** حالة الحساب من مرآة المزامنة: ACTIVE، PENDING_DELETE، DELETED. */
  function gone(account) {
    return Boolean(account) && (account.lifecycle === 'PENDING_DELETE' || account.lifecycle === 'DELETED' || Boolean(account.deleted_at));
  }

  const OWNER_COLUMNS = ['user_id', 'author_id', 'from_id', 'to_id', 'sender_id', 'actor_id', 'target_user_id', 'owner_id'];

  function dropAccountRows(userId) {
    const touched = [];
    for (const [table, bucket] of Object.entries(ctx.mirror)) {
      if (table === 'accounts' || !bucket || typeof bucket !== 'object') continue;
      let changed = false;
      for (const [key, row] of Object.entries(bucket)) {
        if (!row || typeof row !== 'object') continue;
        // تنبيهك أنت عن فعلٍ له: يبقى تنبيهك، بلا اسمه
        if (table === 'notifications' && row.actor_id === userId && row.user_id !== userId) {
          bucket[key] = { ...row, actor_id: null };
          changed = true;
        } else if (OWNER_COLUMNS.some((column) => row[column] === userId)) {
          delete bucket[key];
          changed = true;
        }
      }
      if (changed) touched.push(table);
    }
    return touched;
  }
  // ‹3› stateful statements in between stay in sync.js

  /**
   * Reconcile against the authoritative server, independent of the delta cursor.
   *
   * v0.0.177 could erase the local mirror while keeping a newer cursor, so fresh
   * views arrived but historical works, friends and the Majlis never returned.
   * A successful incremental poll does NOT prove the local mirror is complete.
   *
   * Stage a full, paginated snapshot off-screen; keep the old mirror and queued
   * writes until the server's last page and the owner's ACTIVE row are verified.
   * Never overwrite a working offline copy with an empty or partial response.
   */
  /**
   * النسخة الكاملة رُفضت لأن مكتبة صاحب الجهاز فيها أقل مما عنده، لكن جداول المحادثات فيها كاملة وتؤخذ. كان الرفض يتكرر كل مرة، فلا ينشر الجهاز
   * مفتاح محادثته أبدًا، ويبقى عند أصدقائه «لم يصله بعد».
   */
  let lateAsked = null;
  async function adoptLate(snapshot) {
    for (const table of CONVERSATION_TABLES) for (const [key, row] of Object.entries(snapshot[table] ?? {})) {
      const held = ctx.mirror[table]?.[key];
      if (!held || Number(held.rev) < Number(row.rev)) (ctx.mirror[table] ??= {})[key] = row;
    }
    if (!await ctx.commitMirror(ctx.mirror, ctx.cursor)) return;
    ctx.noteTables();
    ctx.refreshOverlay();
    ctx.emit([...CONVERSATION_TABLES]);
  }

  async function auditMirror({ force = false, serverRestored = false } = {}) {
    if (ctx.auditingMirror) return ctx.auditCompletion;
    const ownerId = ctx.user?.userId;
    if (!ctx.token || !ownerId || ctx.dataOwner !== ownerId || ctx.disposed || ctx.auditingMirror) return;
    // مهلة فشل قديم (حتى يوم) لا تؤخر جداول لم تصل هذا الجهاز بعد: محاولة واحدة لها في كل تشغيل
    const late = !ctx.tablesWhole() && lateAsked !== ownerId;
    if (!late && Date.now() < ctx.nextAuditAttemptAt) return;
    if (late) lateAsked = ownerId;
    const savedAudit = ctx.lastAudit;
    const missingOwner = ctx.cursor > 0 && !ctx.mirror.accounts?.[ownerId];
    const due = missingOwner || !ctx.tablesWhole() || savedAudit?.userId !== ownerId ||
      !Number.isFinite(Number(savedAudit?.at)) ||
      Date.now() - Number(savedAudit.at) >= MIRROR_AUDIT_INTERVAL_MS;
    if (!due && !force) return;
    ctx.auditingMirror = true;
    ctx.auditCompletion = new Promise((resolve) => { ctx.completeAudit = resolve; });
    ctx.emit(['sync']);
    const generation = ctx.sessionGeneration;
    const tokenAtStart = ctx.token;
    const snapshot = {};
    let snapshotCursor = 0;
    let skippedInitialZero = false;
    try {
      let completed = false;
      for (let page = 0; page < MAX_MIRROR_AUDIT_PAGES; page += 1) {
        const continuation = snapshotCursor === 0 && skippedInitialZero ? '&afterZero=1' : '';
        const payload = await request(`/v1/sync?since=${snapshotCursor}${continuation}`);
        if (ctx.disposed || ctx.dataOwner !== ownerId || ctx.user?.userId !== ownerId ||
            ctx.sessionGeneration !== generation || ctx.token !== tokenAtStart) return;
        if (!payload || payload.reset || !payload.changes || typeof payload.changes !== 'object') {
          throw new Error('mirror_audit_invalid_response');
        }
        for (const [table, rows] of Object.entries(payload.changes)) {
          const keyOf = KEYS[table];
          if (!keyOf || !Array.isArray(rows)) continue;
          const bucket = (snapshot[table === 'public_work_views' ? 'work_views' : table] ??= {});
          for (const row of rows) bucket[keyOf(row)] = row;
        }
        const next = Number(payload.cursor);
        if (!Number.isSafeInteger(next) || next < snapshotCursor) throw new Error('mirror_audit_stalled');
        // A migrated dataset can contain 500+ rows at rev=0. The first page
        // supplies all rev=0 rows (the server expands the revision boundary),
        // and the follow-up opts into rev>0. Without this opt-in, since=0
        // would repeat the migrated rows and leave the snapshot incomplete.
        if (payload.more && next === snapshotCursor) {
          if (next !== 0 || skippedInitialZero) throw new Error('mirror_audit_stalled');
          skippedInitialZero = true;
        } else {
          snapshotCursor = next;
          skippedInitialZero = false;
        }
        if (!payload.more) { completed = true; break; }
      }
      if (!completed) throw new Error('mirror_audit_page_limit');
      const owner = snapshot.accounts?.[ownerId];
      if (!owner || gone(owner)) throw new Error('mirror_audit_missing_active_owner');
      // الخادم نفسه رجع لنسخة أقدم: الأصغر متوقع، ورفضه كان يوقف السحب للأبد. نقبله ونُبقي صفوف صاحب الجهاز التي فقدها
      // الخادم، فلا يضيع من هذا الجهاز شيء.
      if (serverRestored) {
        for (const [table, bucket] of Object.entries(ctx.mirror)) for (const [key, row] of Object.entries(bucket ?? {})) {
          if (row?.user_id === ownerId && table !== 'accounts' && !snapshot[table]?.[key]) (snapshot[table] ??= {})[key] = row;
        }
      }
      // A substantially smaller or empty full response is not permission to
      // destroy an older local backup. Retain it for recovery investigation.
      for (const table of ['library', 'work_views', 'collections', 'completions', 'chapter_reads']) {
        const previous = Object.values(ctx.mirror[table] ?? {}).filter((row) => row.user_id === ownerId).length;
        const restored = Object.values(snapshot[table] ?? {}).filter((row) => row.user_id === ownerId).length;
        if (previous > restored) { await adoptLate(snapshot); throw new Error('mirror_audit_shrank_' + table); }
      }
      if (ctx.disposed || ctx.dataOwner !== ownerId || ctx.user?.userId !== ownerId ||
          ctx.sessionGeneration !== generation || ctx.token !== tokenAtStart) return;
      // localStorage.setItem replaces the whole value atomically. A quota error
      // leaves the old backup intact. Advance the cursor ONLY after this succeeds.
      if (!await ctx.commitMirror(snapshot, snapshotCursor, Date.now())) throw new Error('mirror_audit_storage_full');
      if (ctx.disposed || ctx.dataOwner !== ownerId || ctx.user?.userId !== ownerId || ctx.sessionGeneration !== generation || ctx.token !== tokenAtStart) return;
      // ما سحبه الجهاز أثناء المراجعة أحدث من النسخة: يبقى معروضًا فوقها، والمؤشر يرجع إليها فيُعاد سحبه وتطبيقه كاملًا
      if (!serverRestored) {
        for (const [table, bucket] of Object.entries(ctx.mirror)) for (const [key, row] of Object.entries(bucket ?? {})) {
          if (Number(row?.rev) > snapshotCursor) (snapshot[table] ??= {})[key] = row;
        }
      }
      ctx.mirror = snapshot;
      ctx.cursor = snapshotCursor;
      ctx.noteTables();
      ctx.landing = ctx.landing.filter((item) => item.rev > ctx.cursor);
      ctx.refreshOverlay(); // Unsynced local edits remain visible over the restored snapshot.
      ctx.writeLocalCache(CURSOR_KEY, ctx.cursor);
      ctx.lastAudit = { userId: ownerId, at: Date.now() };
      writeJson(MIRROR_AUDIT_KEY, ctx.lastAudit);
      ctx.lastSyncAt = Date.now();
      writeJson('vantara.lastSync', ctx.lastSyncAt);
      ctx.lastError = null;
      ctx.auditRetry(false);
      ctx.auditFailure = null;
      ctx.emit([...Object.keys(KEYS), 'sync']); // Refresh library, friends, profile and Majlis.
      // Changes committed after the snapshot are fetched by the ordinary delta.
      queueMicrotask(() => void pull());
    } catch (error) {
      if (ctx.dataOwner !== ownerId || ctx.user?.userId !== ownerId || ctx.sessionGeneration !== generation) return;
      ctx.auditRetry(true);
      ctx.auditFailure = error?.message ?? 'mirror_audit_failed';
      ctx.lastError = { status: 0, at: Date.now(), code: ctx.auditFailure };
      ctx.emit(['sync']); // Never claim complete synchronization after a failed audit.
    } finally {
      ctx.auditingMirror = false;
      ctx.completeAudit?.();
      ctx.auditCompletion = null;
      ctx.completeAudit = null;
      ctx.emit(['sync']);
    }
  }

  return { auditMirror, consumePairingFromUrl, dropAccountRows, gone };
}
