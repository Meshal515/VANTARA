import test from 'node:test';
import assert from 'node:assert/strict';
import { nodes } from './tune-stage.mjs';

test('الصف المختار يُعرف من شاشة أندرويد: النص في الابن والاختيار على الصف', () => {
  const xml = '<hierarchy><node text="" selected="false" bounds="[0,0][100,100]"><node text="" selected="true" bounds="[0,0][100,50]"><node text="اليابانية" selected="false" bounds="[10,10][30,20]" /></node><node text="" selected="false" bounds="[0,50][100,100]"><node text="الروسية" selected="false" bounds="[10,60][30,70]" /></node></node></hierarchy>';
  const list = nodes(xml);
  assert.deepEqual(list.filter((n) => n.text && n.selected).map((n) => n.text), ['اليابانية']);
  assert.deepEqual(list.find((n) => n.text === 'الروسية'), { text: 'الروسية', selected: false, x: 20, y: 65 });
});
