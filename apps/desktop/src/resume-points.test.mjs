import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createResumePoints, prewarmRanges, resumePoint } from './resume-points.mjs';

const MiB = 1024 * 1024, GiB = 1024 * MiB;
test('موضع المتابعة هو بايت العرض لا بايت القراءة، ولا يُحفظ من البداية ولا بعد النهاية', () => {
  const at = { readPos: 900 * MiB, forwardCacheBytes: 100 * MiB, positionMs: 600_000, durationMs: 1_400_000, fileLength: 2 * GiB };
  assert.equal(resumePoint(at).byte, 800 * MiB);
  assert.equal(resumePoint({ ...at, positionMs: 10_000 }), null);
  assert.equal(resumePoint({ ...at, positionMs: 1_390_000 }), null);
  assert.equal(resumePoint({ ...at, forwardCacheBytes: null }), null);
});
test('التسخين يغطي ما قبل الموضع وما بعده بلا تداخل مع الرأس والذيل', () => {
  const plain = prewarmRanges({ size: 2 * GiB, head: 8 * MiB, tail: 2 * MiB });
  assert.deepEqual(plain, { edges: [{ from: 0, to: 8 * MiB - 1 }, { from: 2 * GiB - 2 * MiB, to: 2 * GiB - 1 }], resume: null });
  const { edges, resume } = prewarmRanges({ size: 2 * GiB, head: 8 * MiB, tail: 2 * MiB, point: { byte: 800 * MiB, bytesPerSecond: MiB } });
  assert.equal(edges[0].to, 2 * MiB - 1);
  assert.ok(resume.from <= 788 * MiB && resume.to >= 806 * MiB - 1);
  for (const byte of [1, 2 * MiB, 2 * GiB - 1]) {
    const r = prewarmRanges({ size: 2 * GiB, head: 8 * MiB, tail: 2 * MiB, point: { byte, bytesPerSecond: 3 * MiB } });
    if (r.resume) assert.ok(r.resume.from > r.edges[0].to && r.resume.to < r.edges[1].from);
  }
  assert.equal(prewarmRanges({ size: 5 * MiB, head: 8 * MiB, tail: 2 * MiB, point: { byte: 9 * GiB, bytesPerSecond: 1 } }).resume, null);
});
test('الموضع يبقى بعد إغلاق التطبيق، والملف التالف لا يمنع التشغيل', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vantara-resume-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'state', 'resume.json'), target = { infoHash: 'a'.repeat(40), fileIdx: 3 };
  await createResumePoints(file).remember(target, { byte: 5, bytesPerSecond: 7 });
  assert.deepEqual(await createResumePoints(file).lookup(target), { byte: 5, bytesPerSecond: 7 });
  assert.equal(await createResumePoints(file).lookup({ ...target, fileIdx: 4 }), null);
  await writeFile(file, '{oops');
  assert.equal(await createResumePoints(file).lookup(target), null);
});
