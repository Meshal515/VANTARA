/**
 * من يُمسك العقد المفصولة في لقطة ذاكرة WebView: أقصر طريق من الجذر إلى كل جذر شجرة مفصولة، مجموعًا بالطريق.
 *   node --max-old-space-size=8000 tools/apk-journeys/heap-retainers.mjs after-switches.heapsnapshot [نمط الاسم]
 */
import { readFileSync } from 'node:fs';

const snap = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const pattern = new RegExp(process.argv[3] ?? '^Detached <?(HTML)?div');
const { nodes, edges, strings, snapshot: { meta } } = snap;
const NF = meta.node_fields, EF = meta.edge_fields, N = NF.length, E = EF.length;
const at = (list, name) => list.indexOf(name);
const nName = at(NF, 'name'), nEdges = at(NF, 'edge_count'), nDetached = at(NF, 'detachedness'), nType = at(NF, 'type');
const eType = at(EF, 'type'), eName = at(EF, 'name_or_index'), eTo = at(EF, 'to_node');
const eTypes = meta.edge_types[eType], nTypes = meta.node_types[nType];
const count = nodes.length / N;
const parent = new Int32Array(count).fill(-1), via = new Int32Array(count).fill(-1), first = new Int32Array(count + 1);
for (let i = 0, e = 0; i < count; i += 1) { first[i] = e; e += nodes[i * N + nEdges]; first[i + 1] = e; }
// اتساع من الجذر بلا المراجع الضعيفة: الطريق الذي يُبقي الشيء حيًا
const queue = [0]; parent[0] = 0;
for (let q = 0; q < queue.length; q += 1) {
  const i = queue[q];
  for (let e = first[i]; e < first[i + 1]; e += 1) {
    if (eTypes[edges[e * E + eType]] === 'weak') continue;
    const to = edges[e * E + eTo] / N;
    if (parent[to] === -1) { parent[to] = i; via[to] = e; queue.push(to); }
  }
}
const label = (i) => `${strings[nodes[i * N + nName]].slice(0, 60)}`;
const edge = (e) => { const t = eTypes[edges[e * E + eType]], n = edges[e * E + eName]; return t === 'element' || t === 'hidden' ? `[${n}]` : `.${strings[n].slice(0, 40)}`; };
const groups = new Map();
let detached = 0;
for (let i = 1; i < count; i += 1) {
  if (parent[i] === -1) continue;
  const name = label(i);
  if (nDetached >= 0 ? nodes[i * N + nDetached] !== 2 && !name.startsWith('Detached') : !name.startsWith('Detached')) continue;
  detached += 1;
  if (!pattern.test(name) && !pattern.test(`Detached ${name}`)) continue;
  const path = [];
  for (let k = i, d = 0; k !== 0 && d < 40; k = parent[k], d += 1) path.push(`${edge(via[k])}→${nDetached >= 0 && nodes[k * N + nDetached] === 2 && !label(k).startsWith('Detached') ? 'Detached ' : ''}${label(k)}`);
  // الجزء الذي قبل أول عقدة مفصولة هو المُمسك
  const chain = path.reverse(); const cut = chain.findIndex((x) => x.includes('Detached'));
  const key = chain.slice(0, (cut < 0 ? chain.length : cut) + 1).map((x) => x.replace(/@\d+/g, '')).join('\n      ');
  groups.set(key, (groups.get(key) ?? 0) + 1);
}
console.log(`عقد: ${count}، مفصولة ومُمسكة: ${detached}، أنواع: ${nTypes.length}`);
for (const [key, n] of [...groups].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`\n×${n}\n      ${key}`);
