import { indexById } from '../core.js';
import type { CodeMap, Scene } from '../types.js';

// Each connection contributes to the sibling graph at its lowest common ancestor.
export function autoLayout(map: CodeMap, original: Scene): Scene {
  const nodes = { ...original.nodes };
  const chains = new Map(Object.values(nodes).map(n => [n.id, [...n.ancestors, n.id]]));
  const outgoing = new Map<string, Map<string, number>>();
  function connect(from: string, to: string, weight: number) {
    const a = chains.get(from)!, b = chains.get(to)!;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (i === a.length || i === b.length) return;
    const neighbors = outgoing.get(a[i]) ?? new Map<string, number>();
    neighbors.set(b[i], (neighbors.get(b[i]) ?? 0) + weight);
    outgoing.set(a[i], neighbors);
  }
  const entities = indexById(map.entities), ports = indexById(map.ports);
  const origin = (entity: string, port?: string) => (port && ports[port].detailNodeId) || entities[entity].canonicalNodeId;
  for (const r of map.relations) connect(origin(r.sourceEntityId, r.sourcePortId), origin(r.targetEntityId, r.targetPortId), r.role === 'main' ? 2 : 1);
  for (const f of map.flows) connect(f.fromNodeId, f.toNodeId, f.kind === 'next' ? 3 : 1);

  for (const parent of Object.values(original.nodes)) {
    const siblings = parent.children;
    if (siblings.length < 2) continue;
    const incoming = new Map(siblings.map(id => [id, 0]));
    const outgoingWeight = new Map<string, number>();
    for (const id of siblings) {
      let total = 0;
      for (const [target, weight] of outgoing.get(id) ?? []) {
        incoming.set(target, incoming.get(target)! + weight);
        total += weight;
      }
      outgoingWeight.set(id, total);
    }
    // Prefer available sources, then a continuation of the previous node.
    // In a cycle prefer the smallest incoming weight. Semantic order breaks ties.
    const remaining = new Set(siblings), order: string[] = [];
    while (remaining.size) {
      const previous = outgoing.get(order[order.length - 1]);
      let best: string | undefined, bestIncoming = Infinity, bestLink = -1, bestOutgoing = -1;
      for (const id of remaining) {
        const degree = incoming.get(id)!, link = previous?.get(id) ?? 0, out = outgoingWeight.get(id)!;
        if (degree < bestIncoming || (degree === bestIncoming && (link > bestLink || (link === bestLink && out > bestOutgoing)))) {
          best = id; bestIncoming = degree; bestLink = link; bestOutgoing = out;
        }
      }
      const id = best!;
      order.push(id); remaining.delete(id);
      for (const [target, weight] of outgoing.get(id) ?? []) incoming.set(target, incoming.get(target)! - weight);
    }

    const columns = Math.ceil(Math.sqrt(order.length)), rows = Math.ceil(order.length / columns);
    const gapX = 0.18 / columns, gapY = 0.16 / rows;
    const size = Math.min((0.92 - (columns - 1) * gapX) / columns, (0.81 - (rows - 1) * gapY) / rows);
    const left = (1 - columns * size - (columns - 1) * gapX) / 2;
    nodes[parent.id] = { ...nodes[parent.id], minExpandWidth: Math.max(360, columns * 190 + 50), minExpandHeight: Math.max(220, rows * 125 + 75) };
    order.forEach((id, i) => {
      const row = Math.floor(i / columns), col = row % 2 ? columns - 1 - i % columns : i % columns;
      nodes[id] = { ...nodes[id], local: { x: left + col * (size + gapX), y: 0.14 + row * (size + gapY), width: size, height: size } };
    });
  }
  return { ...original, nodes };
}
