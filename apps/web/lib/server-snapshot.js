/**
 * VANTARA — Hourly Server Snapshot Manager for Inactive Saved Servers.
 *
 * القواعد الصارمة:
 * - الخادم النشط يعمل بنظام المزامنة الطبيعي (`sync.js`) ولا يدخل هنا.
 * - الخوادم غير النشطة تُفحص بحد أقصى مرة كل ساعة (`SNAPSHOT_INTERVAL_MS`)
 *   وفقط أثناء ظهور التطبيق (`visibilityState === 'visible'`).
 * - صفر طلبات أثناء إغلاق التطبيق أو في الخلفية.
 * - يستخدم `If-None-Match` (`ETag`) لتلقي `304 Not Modified` بحجم 0 بايت عند عدم التغير.
 * - عند عدم الاتصال بالإنترنت يعرض آخر لقطة محفوظة مع وسم واضح أنها قديمة (`offline`).
 */

import { listSavedServers, updateServerSnapshot } from './residency.js';

export const SNAPSHOT_INTERVAL_MS = 60 * 60 * 1000;

export function createServerSnapshotManager({
  getActiveServerId = () => null,
  getDeviceId = () => localStorage.getItem('vantara.device.id') || '',
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  let inFlight = false;

  async function refreshOne(server, { force = false } = {}) {
    if (!server?.url) return { status: 'skipped' };
    const ts = now();
    if (!force && server.lastSnapshotAt && ts - server.lastSnapshotAt < SNAPSHOT_INTERVAL_MS) {
      return { status: 'fresh', server };
    }

    const headers = {};
    if (server.etag) headers['if-none-match'] = server.etag;
    const deviceId = getDeviceId();
    if (deviceId && server.memberToken) {
      headers['x-vantara-server-member'] = `${deviceId}:${server.memberToken}`;
    }

    try {
      const response = await fetchImpl(`${server.url}/v1/server/snapshot`, {
        method: 'GET',
        headers,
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
      const updated = updateServerSnapshot(server.id, {
        name: data.name || server.name,
        avatarKey: data.avatarKey !== undefined ? data.avatarKey : server.avatarKey,
        online: true,
        stale: false,
        infoRev: Number(data.infoRev ?? server.infoRev ?? 1),
        memberCount: data.memberCount ?? server.memberCount ?? 0,
        membersPreview: Array.isArray(data.members) ? data.members : server.membersPreview ?? [],
        membershipStatus: data.membershipStatus === 'NONE' ? server.membershipStatus : data.membershipStatus,
        etag,
        lastSnapshotAt: ts,
      });
      return { status: 'updated', server: updated };
    } catch {
      const updated = updateServerSnapshot(server.id, { online: false, stale: true });
      return { status: 'offline', server: updated };
    }
  }

  async function refreshInactive({ force = false } = {}) {
    if (inFlight) return [];
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible' && !force) {
      return [];
    }
    inFlight = true;
    try {
      const activeId = getActiveServerId();
      const inactive = listSavedServers().filter((s) => s.id !== activeId);
      const results = [];
      for (const server of inactive) {
        results.push(await refreshOne(server, { force }));
      }
      return results;
    } finally {
      inFlight = false;
    }
  }

  return { refreshOne, refreshInactive };
}
