import assert from 'node:assert/strict';
import test from 'node:test';
import { compileLayout, projectFlows, projectRelations, rectIn } from '../src/core.js';
import type { CodeMap, Rect, Scene } from '../src/types.js';
import { autoLayout } from '../src/viewer/auto-layout.js';
import { labelPoints, routeConnections } from '../src/viewer/routing.js';
import type { Connection, Point, RoutingNode } from '../src/viewer/routing.js';
import { example, node } from './helpers.js';

const ids = [...'ABCDEFGHI'], viewport = { x: 0, y: 0, width: 1000, height: 720 };
async function denseMap(): Promise<CodeMap> {
  const map = await example();
  map.rootNodeId = 'root'; map.ports = [];
  map.nodes = [node('root', null), ...ids.map((id, i) => ({ ...node(id, 'root', i), entityIds: [id] }))];
  map.entities = ids.map(id => ({ id, canonicalNodeId: id, kind: 'function', label: id, evidenceIds: [] }));
  map.relations = ['AC', 'CA', 'DF', 'GI', 'AI', 'IF', 'CG', 'EE'].map(([sourceEntityId, targetEntityId]) => ({
    id: sourceEntityId + targetEntityId, sourceEntityId, targetEntityId, type: 'call', role: 'main', claimStatus: 'source', label: '调用', evidenceIds: [],
  }));
  map.flows = [{ id: 'AC-step', ownerNodeId: 'root', fromNodeId: 'A', toNodeId: 'C', kind: 'next', label: '继续', evidenceIds: [] }];
  return map;
}
function boxesFor(scene: Scene) {
  const boxes = new Map<string, RoutingNode>();
  for (const n of Object.values(scene.nodes)) {
    const r = rectIn(scene, n.id)!;
    boxes.set(n.id, { rect: { x: r.x * viewport.width, y: r.y * viewport.height, width: r.width * viewport.width, height: r.height * viewport.height }, ancestors: n.ancestors, container: n.children.length > 0 });
  }
  return boxes;
}
// Independent segment/interior predicate. Border contacts are allowed.
function crossesInterior(a: Point, b: Point, r: Rect) {
  const eps = 1e-7;
  if (a.x === b.x) return a.x > r.x + eps && a.x < r.x + r.width - eps && Math.max(a.y, b.y) > r.y + eps && Math.min(a.y, b.y) < r.y + r.height - eps;
  assert.equal(a.y, b.y);
  return a.y > r.y + eps && a.y < r.y + r.height - eps && Math.max(a.x, b.x) > r.x + eps && Math.min(a.x, b.x) < r.x + r.width - eps;
}
function onLeg(p: Point, a: Point, b: Point) {
  return p.x >= Math.min(a.x, b.x) - 1e-7 && p.x <= Math.max(a.x, b.x) + 1e-7 &&
    p.y >= Math.min(a.y, b.y) - 1e-7 && p.y <= Math.max(a.y, b.y) + 1e-7;
}
const connection = (id: string, from: string, to: string): Connection => ({ id, source: { nodeId: from }, target: { nodeId: to } });

test('自动布局由关系和流程分别驱动，保留原场景、父子层次和大纲顺序', async () => {
  const map = await denseMap(), original = compileLayout(map), before = JSON.stringify(original);
  const bare = { ...map, relations: [], flows: [] };
  const rank = (scene: Scene) => [...ids].sort((a, b) => scene.nodes[a].local.y - scene.nodes[b].local.y || scene.nodes[a].local.x - scene.nodes[b].local.x);
  const ordered = rank(autoLayout(bare, original));
  const linked = { ...bare, relations: [{ ...map.relations[0], sourceEntityId: 'I', targetEntityId: 'B' }] };
  assert.notDeepEqual(rank(autoLayout(linked, original)), ordered);
  const flowOnly = { ...bare, flows: [{ ...map.flows[0], fromNodeId: 'I', toNodeId: 'B' }] };
  assert.notDeepEqual(rank(autoLayout(flowOnly, original)), ordered);
  const auto = autoLayout(map, original);
  assert.deepEqual(auto, autoLayout({ ...map, relations: [...map.relations].reverse(), nodes: [...map.nodes].reverse() }, compileLayout({ ...map, nodes: [...map.nodes].reverse() })));
  assert.equal(JSON.stringify(original), before);
  assert.deepEqual(auto.nodes.root.children, ids);
  for (const id of ids) {
    const r = auto.nodes[id].local;
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width < 1 && r.y + r.height < 1);
    assert.deepEqual(auto.nodes[id].ancestors, ['root']);
    for (const other of ids.filter(other => other !== id)) {
      const q = auto.nodes[other].local;
      assert.ok(r.x + r.width < q.x || q.x + q.width < r.x || r.y + r.height < q.y || q.y + q.height < r.y);
    }
  }
});

test('九卡密集图的实体与流程绕开第三方卡片，并行、反向和递归有独立轨迹', async t => {
  const map = await denseMap(), original = compileLayout(map), auto = autoLayout(map, original), expanded = new Set(['root']);
  const projected = (scene: Scene) => [...projectRelations(map, scene, expanded).edges, ...projectFlows(map, scene, expanded).edges.map(f => ({ ...f, id: f.memberFlowIds[0] }))];
  assert.deepEqual(projected(auto), projected(original));
  const edges = projected(auto), before = routeConnections(edges, boxesFor(original), viewport);
  for (const [mode, scene] of [['原布局', original], ['自动布局', auto]] as const) {
    const boxes = boxesFor(scene), routes = routeConnections(edges, boxes, viewport);
    assert.deepEqual(routes, routeConnections(edges, boxes, viewport));
    assert.equal(routes.size, 9);
    let segments = 0;
    for (const edge of edges) {
      const points = routes.get(edge.id)!.points;
      assert.ok(points.length >= 2);
      segments += points.length - 1;
      for (const [i, b] of points.entries()) {
        if (!i) continue;
        const a = points[i - 1];
        assert.ok(a.x === b.x || a.y === b.y);
        for (const id of ids) assert.equal(crossesInterior(a, b, boxes.get(id)!.rect), false, `${mode} ${edge.id} crosses ${id}`);
      }
      for (const p of labelPoints(points)) assert.ok(points.some((b, i) => i > 0 && onLeg(p, points[i - 1], b)));
    }
    const forward = routes.get('edge:AC')!.points, reverse = [...routes.get('edge:CA')!.points].reverse(), parallel = routes.get('AC-step')!.points;
    assert.equal(new Set([forward, reverse, parallel].map(p => JSON.stringify(p[0]))).size, 3);
    assert.equal(new Set([forward, reverse, parallel].map(p => JSON.stringify(p.at(-1)))).size, 3);
    const loop = routes.get('edge:EE')!.points;
    assert.ok(loop.length >= 4); assert.notDeepEqual(loop[0], loop.at(-1));
    if (scene === original) {
      assert.ok(crossesInterior(forward[0], { x: forward.at(-1)!.x, y: forward[0].y }, boxes.get('B')!.rect));
      const tracks = [forward, reverse, parallel].map(path => path.find((p, i) => i > 0 && Math.abs(p.x - path[i - 1].x) > boxes.get('B')!.rect.width)!.y);
      assert.equal(new Set(tracks).size, 3);
      t.diagnostic(`A ↔ C 跨过 B 的三条横轨 y = ${tracks.map(n => n.toFixed(1)).join(', ')} px`);
    } else assert.notDeepEqual(routes.get('edge:AC'), before.get('edge:AC'));
    t.diagnostic(`${mode} 9 条连线，${segments} 段，穿过卡片内部 0 段`);
  }
});

test('视口外端点按方位裁剪，展开区域边界能连到内部，旁侧展开区域参与避障', () => {
  const box = (x: number, y: number, width: number, height: number, ancestors: string[], container = false): RoutingNode => ({ rect: { x, y, width, height }, ancestors, container });
  const boxes = new Map([
    ['region', box(20, 60, 500, 450, [], true)], ['inside', box(90, 160, 150, 70, ['region'])],
    ['other-region', box(560, 130, 200, 180, [], true)], ['outside', box(1150, 140, 100, 100, [])],
  ]);
  const routes = routeConnections([connection('inner', 'region', 'inside'), connection('external', 'inside', 'outside')], boxes, viewport);
  const inner = routes.get('inner')!.points, r = boxes.get('region')!.rect;
  assert.ok(inner[0].x === r.x || inner[0].x === r.x + r.width || inner[0].y === r.y + r.height);
  assert.ok(inner.every(p => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height));
  const route = routes.get('external')!;
  assert.equal(route.outside, true); assert.equal(route.points.at(-1)!.x, viewport.width);
  for (const [i, p] of route.points.entries()) if (i) assert.equal(crossesInterior(route.points[i - 1], p, boxes.get('other-region')!.rect), false);
});
