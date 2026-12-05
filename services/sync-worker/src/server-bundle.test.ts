/**
 * حزمة الخادم الشخصي (apps/web/server-bundle) هي ما ينشره معالج «إنشاء خادم» لكل مستخدم. كانت تتأخر عن الكود:
 * ترحيلات 0063–0065 وإصلاحات الدخول لم تصلها، فكل خادم جديد ينشأ ناقصًا. هذا الاختبار يفشل متى تأخرت.
 * الإصلاح دائمًا: node tools/build-server-bundle.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');
const bundleSql = readFileSync(join(root, 'apps/web/server-bundle/migrations.sql'), 'utf8');
const bundleWorker = readFileSync(join(root, 'apps/web/server-bundle/worker.mjs'), 'utf8');

describe('حزمة الخادم الشخصي تساوي الكود (كل الخوادم سواء)', () => {
  it('تحمل كل ترحيل في المستودع', () => {
    const missing = readdirSync(join(root, 'services/sync-worker/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .filter((f) => !bundleSql.includes(`=== ${f} ===`));
    expect(missing).toEqual([]);
  });

  it('تحمل إصلاحات الدخول نفسها (رأس العضوية بمعرّف أندرويد، ونقل الثقة السابقة، و«لست أنا»)', () => {
    expect(bundleWorker).toContain('lastIndexOf(":")');
    expect(bundleWorker).toContain('credential_hash <> ?');
    expect(bundleWorker).toContain('security_events');
  });
});
