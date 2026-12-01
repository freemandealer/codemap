import { compareId } from '../core.js';
import type { Rect } from '../types.js';

export interface Point { x: number; y: number }
export interface RoutingNode { rect: Rect; ancestors: string[]; container: boolean; outsideScope?: boolean }
export interface Connection { id: string; source: { nodeId: string }; target: { nodeId: string } }
export interface Route { points: Point[]; outside: boolean }
type Side = 'left' | 'right' | 'top' | 'bottom';
interface Port {
  id: string; edge: string; side: Side; point: Point; direction: Point; outside: boolean;
  low: number; high: number; sort: number;
}
const directions = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };
const verticalSide = (side: Side) => side === 'left' || side === 'right';
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));
const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;
function clip(r: Rect, bounds: Rect): Rect | undefined {
  const x = Math.max(r.x, bounds.x), y = Math.max(r.y, bounds.y);
  const width = Math.min(right(r), right(bounds)) - x, height = Math.min(bottom(r), bottom(bounds)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}
function facing(r: Rect, other: Rect): Side {
  const a = center(r), b = center(other), dx = b.x - a.x, dy = b.y - a.y;
  const gapX = Math.abs(dx) - (r.width + other.width) / 2, gapY = Math.abs(dy) - (r.height + other.height) / 2;
  return gapX >= gapY ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top');
}
// Positive distance to the first box along the outward normal. A port can start on a box edge.
function room(p: Point, d: Point, obstacles: Rect[], bounds: Rect): number {
  const horizontal = d.x !== 0, sign = horizontal ? d.x : d.y;
  const pos = horizontal ? p.x : p.y, cross = horizontal ? p.y : p.x;
  let free = sign > 0 ? (horizontal ? right(bounds) : bottom(bounds)) - pos : pos - (horizontal ? bounds.x : bounds.y);
  for (const r of obstacles) {
    if (cross <= (horizontal ? r.y : r.x) || cross >= (horizontal ? bottom(r) : right(r))) continue;
    const gap = sign > 0 ? (horizontal ? r.x : r.y) - pos : pos - (horizontal ? right(r) : bottom(r));
    if (gap >= 0) free = Math.min(free, gap);
  }
  return Math.max(0, free);
}
function contact(r: Rect, side: Side): Point {
  const p = center(r);
  if (verticalSide(side)) p.x = side === 'left' ? r.x : right(r);
  else p.y = side === 'top' ? r.y : bottom(r);
  return p;
}
function makePort(id: string, otherId: string, edge: string, nodes: ReadonlyMap<string, RoutingNode>, boxes: Rect[], bounds: Rect): Port {
  const node = nodes.get(id)!, other = nodes.get(otherId)!, toward = center(other.rect);
  const visible = clip(node.rect, bounds);
  let side: Side, point: Point, inward = false, outside = false;
  let band = visible ?? bounds;
  if (!visible || node.outsideScope) {
    // Intersect the ray to the actual offscreen region with the viewport.
    const from = center(bounds), dest = center(node.rect);
    const dx = dest.x - from.x, dy = dest.y - from.y;
    const horizontal = Math.abs(dx) * bounds.height >= Math.abs(dy) * bounds.width;
    side = horizontal ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top');
    const t = horizontal ? bounds.width / (2 * Math.abs(dx || 1)) : bounds.height / (2 * Math.abs(dy || 1));
    point = contact(bounds, side);
    if (horizontal) point.y = from.y + dy * t; else point.x = from.x + dx * t;
    band = bounds; outside = true; inward = true;
  } else {
    if (id === otherId) {
      const sides: Side[] = ['right', 'bottom', 'left', 'top'];
      side = sides.reduce((best, s) => room(contact(visible, s), directions[s], boxes, bounds) >
        room(contact(visible, best), directions[best], boxes, bounds) ? s : best);
    } else if (other.ancestors.includes(id)) {
      // A container-to-descendant connection enters the interior at the nearest boundary.
      const sides: Side[] = ['left', 'right', 'bottom'];
      side = sides.reduce((best, s) => distance(contact(visible, s), toward) < distance(contact(visible, best), toward) ? s : best);
      inward = true;
    } else {
      side = facing(node.rect, other.rect);
    }
    point = contact(visible, side);
    const real = contact(node.rect, side);
    if (Math.abs(verticalSide(side) ? point.x - real.x : point.y - real.y) > 1e-7) { outside = true; inward = true; }
  }
  const d = directions[side], vertical = verticalSide(side);
  return { id, edge, side, point, direction: inward ? { x: -d.x, y: -d.y } : d, outside,
    low: vertical ? band.y : band.x, high: vertical ? bottom(band) : right(band), sort: vertical ? toward.y : toward.x };
}

function crosses(a: Point, b: Point, r: Rect): boolean {
  if (a.y === b.y) return a.y > r.y && a.y < bottom(r) && Math.min(a.x, b.x) < right(r) && Math.max(a.x, b.x) > r.x;
  return a.x > r.x && a.x < right(r) && Math.min(a.y, b.y) < bottom(r) && Math.max(a.y, b.y) > r.y;
}
function simplify(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const p of points) {
    const b = result.at(-1), a = result.at(-2);
    if (b && p.x === b.x && p.y === b.y) continue;
    if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) result.pop();
    result.push(p);
  }
  return result;
}

// On the uncommon multi-obstacle detour, walk the grid of obstacle-side coordinates.
// A shared visit budget bounds the extra work for an entire visible frame.
function gridDetour(start: Point, end: Point, obstacles: Rect[], railsX: number[], railsY: number[], budget: { visits: number }): Point[] | undefined {
  const xs = [...new Set([start.x, end.x, ...railsX])].sort((a, b) => a - b);
  const ys = [...new Set([start.y, end.y, ...railsY])].sort((a, b) => a - b);
  const columns = xs.length, key = (p: Point) => ys.indexOf(p.y) * columns + xs.indexOf(p.x);
  const point = (i: number) => ({ x: xs[i % columns], y: ys[Math.floor(i / columns)] });
  const first = key(start), last = key(end), costs = new Map([[first, 0]]), prev = new Map<number, number>();
  const queue: { index: number; score: number }[] = [{ index: first, score: distance(start, end) }];
  // Binary min-heap with lazy deletion.
  function push(index: number, score: number) {
    let i = queue.length;
    while (i > 0) { const parent = (i - 1) >> 1; if (queue[parent].score <= score) break; queue[i] = queue[parent]; i = parent; }
    queue[i] = { index, score };
  }
  const visited = new Set<number>();
  while (queue.length && budget.visits > 0 && visited.size < 1800) {
    const current = queue[0].index, tail = queue.pop()!;
    if (queue.length) {
      let i = 0;
      while (2 * i + 1 < queue.length) {
        let child = 2 * i + 1;
        if (child + 1 < queue.length && queue[child + 1].score < queue[child].score) child++;
        if (tail.score <= queue[child].score) break;
        queue[i] = queue[child]; i = child;
      }
      queue[i] = tail;
    }
    if (current === last) {
      const path = [end];
      for (let i = last; i !== first;) { i = prev.get(i)!; path.push(point(i)); }
      return path.reverse();
    }
    if (visited.has(current)) continue;
    visited.add(current); budget.visits--;
    const p = point(current), col = current % columns, row = Math.floor(current / columns);
    const neighbors: number[] = [];
    if (col > 0) neighbors.push(current - 1);
    if (col + 1 < columns) neighbors.push(current + 1);
    if (row > 0) neighbors.push(current - columns);
    if (row + 1 < ys.length) neighbors.push(current + columns);
    const parent = prev.get(current);
    for (const i of neighbors) {
      if (visited.has(i)) continue;
      const next = point(i);
      const turns = parent !== undefined && (parent % columns === col) !== (i % columns === col);
      const cost = costs.get(current)! + distance(p, next) + (turns ? 12 : 0);
      if (cost >= (costs.get(i) ?? Infinity) || obstacles.some(r => crosses(p, next, r))) continue;
      prev.set(i, current); costs.set(i, cost); push(i, cost + distance(next, end));
    }
  }
}

function routePair(a: Port, b: Port, obstacles: Rect[], bounds: Rect, rank: number, total: number, budget: { visits: number }): Point[] {
  const clearance = 5 + Math.min(rank * 3, 18);
  function escape(p: Port): Point {
    const free = room(p.point, p.direction, obstacles, bounds);
    const step = a.id === b.id ? Math.min(28 + rank * 4, free * 0.6) : Math.min(8 + rank * 2, free * 0.22);
    return { x: p.point.x + step * p.direction.x, y: p.point.y + step * p.direction.y };
  }
  const start = escape(a), end = escape(b);
  const shift = (rank - (total - 1) / 2) * 6;
  const middle = (u: number, v: number) => (u + v) / 2 + clamp(shift, -Math.abs(u - v) / 3, Math.abs(u - v) / 3);
  const midX = middle(start.x, end.x), midY = middle(start.y, end.y);
  let best: Point[] = [], bestHits = Infinity, bestCost = Infinity;
  function consider(inner: Point[]) {
    const path = simplify([a.point, start, ...inner, end, b.point]);
    let hits = 0, cost = path.length * 10;
    for (let i = 1; i < path.length; i++) {
      const u = path[i - 1], v = path[i];
      cost += distance(u, v);
      for (const r of obstacles) if (crosses(u, v, r)) hits++;
      if (hits > bestHits) return;
    }
    if (hits < bestHits || (hits === bestHits && cost < bestCost)) { best = path; bestHits = hits; bestCost = cost; }
  }
  const viaX = (x: number) => consider([{ x, y: start.y }, { x, y: end.y }]);
  const viaY = (y: number) => consider([{ x: start.x, y }, { x: end.x, y }]);
  // Opposing ports use a shared corridor with separate tracks. The L options also
  // cover perpendicular entrances and near-touching boxes.
  viaX(midX); viaY(midY);
  consider([{ x: start.x, y: end.y }]); consider([{ x: end.x, y: start.y }]);
  if (!bestHits) return best;
  const rails = (axis: 'x' | 'y', mid: number) => {
    const size = axis === 'x' ? 'width' : 'height', lo = bounds[axis], hi = lo + bounds[size];
    const values = [lo + 1, hi - 1];
    for (const r of obstacles) values.push(r[axis] - clearance, r[axis] + r[size] + clearance);
    return [...new Set(values.filter(v => v >= lo && v <= hi))].sort((u, v) => Math.abs(u - mid) - Math.abs(v - mid) || u - v);
  };
  const xs = rails('x', midX), ys = rails('y', midY);
  for (const x of xs.slice(0, 26)) viaX(x);
  for (const y of ys.slice(0, 26)) viaY(y);
  if (!bestHits) return best;
  const detour = budget.visits && gridDetour(start, end, obstacles, xs, ys, budget);
  if (detour) consider(detour);
  return best;
}

export function routeConnections(edges: Connection[], nodes: ReadonlyMap<string, RoutingNode>, viewport: Rect): Map<string, Route> {
  const visible = [...nodes].filter(([, n]) => !n.outsideScope && clip(n.rect, viewport));
  const boxes = visible.filter(([, n]) => !n.container).map(([, n]) => n.rect);
  const sides = new Map<string, Port[]>(), pairs = new Map<string, string[]>();
  const prepared = edges.map(edge => {
    const from = edge.source.nodeId, to = edge.target.nodeId;
    const pair = JSON.stringify([from, to].sort(compareId));
    const members = pairs.get(pair) ?? []; members.push(edge.id); pairs.set(pair, members);
    const a = makePort(from, to, edge.id, nodes, boxes, viewport), b = makePort(to, from, edge.id, nodes, boxes, viewport);
    for (const port of [a, b]) {
      const key = JSON.stringify([port.id, port.side]);
      const ports = sides.get(key) ?? []; ports.push(port); sides.set(key, ports);
    }
    return { a, b, members, id: edge.id };
  });
  for (const ports of sides.values()) {
    ports.sort((a, b) => a.sort - b.sort || compareId(a.edge, b.edge));
    ports.forEach((p, i) => {
      const axis = verticalSide(p.side) ? 'y' : 'x', length = p.high - p.low;
      const step = Math.min(18, length / (ports.length + 1));
      const spread = step * (ports.length - 1) / 2, pad = Math.min(3, length / (ports.length + 1));
      p.point[axis] = clamp(p.point[axis], p.low + spread + pad, p.high - spread - pad) + i * step - spread;
    });
  }
  for (const members of pairs.values()) members.sort(compareId);
  const routes = new Map<string, Route>(), budget = { visits: 8000 };
  for (const { a, b, members, id } of prepared) {
    const source = nodes.get(a.id)!, target = nodes.get(b.id)!;
    const obstacles: Rect[] = [];
    let bounds = viewport;
    for (const [nodeId, n] of visible) {
      if (n.container && (source.ancestors.includes(nodeId) || target.ancestors.includes(nodeId))) {
        obstacles.push({ ...n.rect, height: Math.min(36, n.rect.height) });
        if (source.ancestors.includes(nodeId) && target.ancestors.includes(nodeId)) bounds = clip(bounds, n.rect) ?? bounds;
      } else obstacles.push(n.rect);
    }
    routes.set(id, { points: routePair(a, b, obstacles, bounds, members.indexOf(id), members.length, budget), outside: a.outside || b.outside });
  }
  return routes;
}

// Sample along the actual polyline, including the middle of each short leg.
export function labelPoints(points: Point[]): Point[] {
  const legs = points.slice(1).map((p, i) => ({ a: points[i], b: p, length: distance(points[i], p) }));
  const total = legs.reduce((sum, leg) => sum + leg.length, 0);
  const lerp = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const samples = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9].map(f => {
    let offset = total * f;
    for (const leg of legs) {
      if (offset <= leg.length && leg.length) return lerp(leg.a, leg.b, offset / leg.length);
      offset -= leg.length;
    }
    return points[points.length - 1];
  });
  return [...samples, ...legs.map(l => lerp(l.a, l.b, 0.5))];
}
