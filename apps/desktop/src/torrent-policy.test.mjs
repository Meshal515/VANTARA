import test from 'node:test';
import assert from 'node:assert/strict';
import { engineArgs, libtorrentArgs, engineOrder, selectTorrentFile } from './torrent-policy.mjs';

test('engine selection retains channel-independent fallback and explicit preference', () => {
  const binaries = { libtorrent: 'lib.exe', rqbit: 'rq.exe' };
  assert.deepEqual(engineOrder({ binaries, preference: 'auto', now: 100 }), ['libtorrent','rqbit']);
  assert.deepEqual(engineOrder({ binaries, preference: 'rqbit', now: 100 }), ['rqbit']);
  assert.deepEqual(engineOrder({ binaries, preference: 'libtorrent-only', now: 100 }), ['libtorrent']);
  assert.deepEqual(engineOrder({ binaries, preference: 'auto', now: 100, libtorrentBlockedUntil: 200 }), ['rqbit']);
});
test('engine args retain explicit ports and reject invalid input', () => {
  const input = { apiPort: 3030, listenPort: 51413, dir: 'cache' };
  assert.deepEqual(engineArgs(input), ['-v','error','--http-api-listen-addr','127.0.0.1:3030','--disable-lsd','--listen-port','51413','server','start','cache','--disable-persistence']);
  assert.ok(engineArgs({...input,dhtPersistence:false}).includes('--disable-dht-persistence'));
  assert.deepEqual(libtorrentArgs({...input,parentPid:42}), ['--api-port=3030','--listen-port=51413','--dir=cache','--parent-pid=42']);
  assert.throws(() => engineArgs({...input,listenPort:0}));
  assert.throws(() => libtorrentArgs({...input,testPeer:'10.0.0.5:6881'}));
});
test('torrent file selection preserves explicit index, unique file and ambiguity rejection', () => {
  const files = [{name:'A/episode.mkv',length:100},{name:'B/episode.mkv',length:200}];
  assert.equal(selectTorrentFile(files,{fileIdx:1}),1);
  assert.equal(selectTorrentFile(files,{filename:'B/episode.mkv'}),1);
  assert.throws(() => selectTorrentFile(files,{filename:'episode.mkv'}));
  assert.throws(() => selectTorrentFile(files,{}));
  assert.throws(() => selectTorrentFile(files,{fileIdx:2}));
  assert.equal(selectTorrentFile([{name:'Sample/sample.mp4',length:10},{name:'Movie.mkv',length:100},{name:'Movie.srt',length:1}],{}),1);
});
