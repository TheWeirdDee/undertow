import type { Path, Node as Neo4jNode, Integer } from 'neo4j-driver';

function toPlain(value: unknown): unknown {
  if (value && typeof value === 'object' && 'toNumber' in value) {
    return (value as Integer).toNumber();
  }
  return value;
}

export interface PathHop {
  label: string;
  properties: Record<string, unknown>;
}

export interface PathRel {
  type: string;
  properties: Record<string, unknown>;
}

export interface PathSummary {
  hops: PathHop[]; // every node in order, start to end
  rels: PathRel[]; // relationship type + properties per segment, same order
  length: number;
}

/** Flattens a driver Path into plain, loggable data -- node labels/properties in order and each hop's relationship type + properties. */
export function summarizePath(path: Path): PathSummary {
  const nodeToHop = (n: Neo4jNode): PathHop => ({
    label: n.labels[0] ?? '(no label)',
    properties: Object.fromEntries(Object.entries(n.properties).map(([k, v]) => [k, toPlain(v)])),
  });

  const hops: PathHop[] = [nodeToHop(path.start)];
  const rels: PathRel[] = [];
  for (const seg of path.segments) {
    rels.push({
      type: seg.relationship.type,
      properties: Object.fromEntries(Object.entries(seg.relationship.properties).map(([k, v]) => [k, toPlain(v)])),
    });
    hops.push(nodeToHop(seg.end));
  }

  return { hops, rels, length: path.length };
}

export function formatPathSummary(s: PathSummary): string {
  const parts: string[] = [];
  s.hops.forEach((hop, i) => {
    const label = (hop.properties.name ?? hop.properties.package_name ?? hop.properties.handle ?? hop.properties.path ?? hop.label) as string;
    parts.push(`${hop.label}(${label})`);
    if (i < s.rels.length) parts.push(`-[:${s.rels[i]!.type}]->`);
  });
  return parts.join(' ');
}
