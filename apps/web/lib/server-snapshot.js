/**
 * VANTARA — Hourly Server Snapshot Manager for every saved server (identity, membership), plus the join waiting screen.
 *
 * القواعد الصارمة:
 * - الخادم النشط يعمل بنظام المزامنة الطبيعي (`sync.js`) ولا يدخل هنا.
 * - الخوادم غير النشطة تُفحص بحد أقصى مرة كل ساعة (`SNAPSHOT_INTERVAL_MS`)
 *   وفقط أثناء ظهور التطبيق (`visibilityState === 'visible'`).
 * - صفر طلبات أثناء إغلاق التطبيق أو في الخلفية.
 * - يستخدم `If-None-Match` (`ETag`) لتلقي `304 Not Modified` بحجم 0 بايت عند عدم التغير.
 * - عند عدم الاتصال بالإنترنت يعرض آخر لقطة محفوظة مع وسم واضح أنها قديمة (`offline`).
 */

import { getSavedServer, listSavedServers, resolveServerMediaUrl, updateServerSnapshot } from './residency.js';
import { clientVersionHeaders } from './config.js';
import { credentialFor } from './session-store.js';

export const SNAPSHOT_INTERVAL_MS = 60 * 60 * 1000;

export function createServerSnapshotManager({
  getDeviceId = () => localStorage.getItem('vantara.device.id') || '',
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  let inFlight = false;

  async function recoverMemberToken(server) {
    const deviceId = getDeviceId();
    const deviceCredential = credentialFor(server.id, server.url);
    if (!deviceId || !deviceCredential) return null;
    try {
      const response = await fetchImpl(`${server.url}/v1/membership/request`, {
        method: 'POST',
        headers: { ...clientVersionHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId, deviceCredential, displayName: server.requestName || 'عضو' }),
      });
      const out = response.ok ? await response.json().catch(() => null) : null;
      return out?.status === 'APPROVED' && typeof out.memberToken === 'string' ? out.memberToken : null;
    } catch {
      return null;
    }
  }

  async function pollPendingRequest(server) {
    if (!server?.url || !server?.requestId || !server?.requestSecret) {
      return { status: 'pending_no_secret', server };
    }
    try {
      const response = await fetchImpl(
        `${server.url}/v1/membership/status?requestId=${encodeURIComponent(server.requestId)}`,
        {
          method: 'GET',
          headers: { ...clientVersionHeaders(), 'x-vantara-request-secret': server.requestSecret },
        },
      );
      if (!response.ok) return { status: 'pending_error', httpStatus: response.status, server };
      const data = await response.json().catch(() => null);
      if (!data) return { status: 'pending_error', server };
      // رمز العضوية يُسلَّم مرة واحدة؛ إن ضاع (انقطاع بعد التسليم) يُرسل الجهاز طلبًا جديدًا. الحساب يُختار بعد القبول.
      // قُبل لكن رمز العضوية سُلّم مرة وضاع (انقطاع بعد التسليم): الجهاز نفسه ببرهانه يطلب رمزًا جديدًا، فلا يعلق «بانتظار الموافقة»
      if (data.status === 'APPROVED' && !data.memberToken && !data.userId) {
        const recovered = await recoverMemberToken(server);
        if (recovered) data.memberToken = recovered;
      }
      if (data.status === 'APPROVED' && (data.memberToken || data.userId)) {
        const promoted = updateServerSnapshot(server.id, {
          membershipStatus: 'ACTIVE',
          ...(data.memberToken ? { memberToken: data.memberToken } : {}),
          userId: data.userId ?? server.userId ?? null,
          requestSecret: null,
          online: true,
          stale: false,
          lastSnapshotAt: 0,
        });
        return refreshOne(promoted, { force: true });
      }
      if (data.status === 'REJECTED' || data.status === 'EXPIRED' || data.status === 'CANCELLED') {
        const ended = updateServerSnapshot(server.id, {
          membershipStatus: 'ENDED',
          requestSecret: null,
          online: true,
          stale: false,
          lastSnapshotAt: now(),
        });
        return { status: 'ended', server: ended };
      }
      return { status: 'still_pending', server };
    } catch {
      return { status: 'offline', server };
    }
  }

  async function refreshOne(server, { force = false } = {}) {
    if (!server?.url) return { status: 'skipped' };
    if (server.membershipStatus === 'PENDING' && server.requestId && server.requestSecret) {
      return pollPendingRequest(server);
    }
    const ts = now();
    if (!force && server.lastSnapshotAt && ts - server.lastSnapshotAt < SNAPSHOT_INTERVAL_MS) {
      return { status: 'fresh', server };
    }

    const headers = clientVersionHeaders();
    if (server.etag) headers['if-none-match'] = server.etag;
    const deviceId = getDeviceId();
    if (deviceId && server.memberToken) {
      headers['x-vantara-server-member'] = `${deviceId}:${server.memberToken}`;
    }

    try {
      const response = await fetchImpl(`${server.url}/v1/server/snapshot`, {
        method: 'GET',
        headers, // clientVersionHeaders() أعلاه
      });

      if (response.status === 304) {
        const updated = updateServerSnapshot(server.id, {
          online: true,
          stale: false,
          lastSnapshotAt: ts,
        });
        return { status: 'not_modified', server: updated };
      }

      if (!response.ok) {
        const updated = updateServerSnapshot(server.id, { online: false, stale: true });
        return { status: 'error', httpStatus: response.status, server: updated };
      }

      const data = await response.json().catch(() => null);
      if (!data) return { status: 'error', server };

      const etag = response.headers.get('etag') ?? server.etag ?? null;
      const membersPreview = Array.isArray(data.members)
        ? data.members.map((m) => ({
            ...m,
            avatarKey: resolveServerMediaUrl(m.avatarKey, server.url),
          }))
        : (server.membersPreview ?? []);
      const updated = updateServerSnapshot(server.id, {
        name: data.name || server.name,
        avatarKey: data.avatarKey !== undefined ? resolveServerMediaUrl(data.avatarKey, server.url) : server.avatarKey,
        joinPolicy: data.joinPolicy !== undefined ? data.joinPolicy : (server.joinPolicy ?? null),
        migratedToUrl: data.migratedToUrl !== undefined ? data.migratedToUrl : (server.migratedToUrl ?? null),
        online: true,
        stale: false,
        infoRev: Number(data.infoRev ?? server.infoRev ?? 1),
        memberCount: data.memberCount ?? server.memberCount ?? 0,
        membersPreview,
        membershipStatus: (data.membershipStatus && data.membershipStatus !== 'NONE') ? data.membershipStatus : server.membershipStatus,
        etag,
        lastSnapshotAt: ts,
      });
      return { status: 'updated', server: updated };
    } catch {
      const updated = updateServerSnapshot(server.id, { online: false, stale: true });
      return { status: 'offline', server: updated };
    }
  }

  async function refreshServers({ force = false } = {}) {
    if (inFlight) return [];
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible' && !force) {
      return [];
    }
    inFlight = true;
    try {
      // كل الخوادم المحفوظة، والنشط منها: هوية الخادم (اسمه وصورته) لم تعد تصل عبر مزامنة المجلس (0062)،
      // وطلب انضمام معلّق للخادم النشط نفسه يُفحص. الوسم يجعل غير المتغير 304 بقراءتين.
      const inactive = listSavedServers();
      const results = [];
      for (const server of inactive) {
        results.push(await refreshOne(server, { force }));
      }
      return results;
    } finally {
      inFlight = false;
    }
  }

  async function cancelPending(serverId) {
    const server = getSavedServer(serverId);
    if (!server?.url || !server?.requestId || !server?.requestSecret) return { ok: false };
    try {
      const response = await fetchImpl(`${server.url}/v1/membership/cancel`, {
        method: 'POST',
        headers: { ...clientVersionHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: server.requestId, requestSecret: server.requestSecret }),
      });
      if (response.ok) {
        updateServerSnapshot(server.id, { membershipStatus: 'ENDED', requestSecret: null });
        return { ok: true };
      }
      return { ok: false, status: response.status };
    } catch {
      return { ok: false };
    }
  }

  /**
   * شاشة الانتظار: قرار المالك يصل خلال ثوانٍ بلا فحص دائم. يعمل فقط ما دامت الشاشة مفتوحة وظاهرة، يبدأ سريعًا ثم يتباطأ
   * إلى كل 10 ثوانٍ، ويتوقف بعد 15 دقيقة أو عند القرار أو بمغادرة الشاشة. كل فحص قراءة D1 واحدة بمفتاح أساسي.
   * يرجع دالة الإيقاف.
   */
  function watchPending({
    onResolved = () => {},
    schedule = [1500, 2500, 4000, 6000, 8000, 10_000],
    maxMs = 15 * 60_000,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    const startedAt = now();
    let step = 0;
    let timer = null;
    let stopped = false;
    const waiting = () => listSavedServers().filter((s) => s.membershipStatus === 'PENDING' && s.requestId && s.requestSecret);
    const tick = async () => {
      timer = null;
      if (stopped || now() - startedAt > maxMs || !waiting().length) return;
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        for (const server of waiting()) {
          const out = await pollPendingRequest(server);
          if (stopped) return;
          if (!['still_pending', 'pending_error', 'pending_no_secret', 'offline'].includes(out.status)) onResolved(out);
        }
      }
      if (!stopped) timer = setTimer(tick, schedule[Math.min(step++, schedule.length - 1)]);
    };
    timer = setTimer(tick, 0);
    return () => {
      stopped = true;
      if (timer !== null) clearTimer(timer);
    };
  }

  return { refreshOne, refreshServers, cancelPending, watchPending };
}
