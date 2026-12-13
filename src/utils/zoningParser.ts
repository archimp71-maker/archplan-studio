import { ZoningEdgeItem, ZoningInfo, ZoningNodeItem, ZoneCode } from '../types';

function inferZone(id: string, label: string): ZoneCode | 'ENT' | 'SVC' {
  const up = id.toUpperCase();
  if (up.startsWith('ENT') || label.includes('진입') && !label.includes('서비스')) return 'ENT';
  if (up.startsWith('SVC') || label.includes('서비스 진입') || label.includes('하역 진입')) return 'SVC';
  if (up.startsWith('Z1') || label.includes('핵심')) return 'Z1';
  if (up.startsWith('Z2') || label.includes('공용') || label.includes('로비')) return 'Z2';
  if (up.startsWith('Z3') || label.includes('지원')) return 'Z3';
  if (up.startsWith('Z4') || label.includes('관리')) return 'Z4';
  if (up.startsWith('Z5') || label.includes('서비스') || label.includes('설비')) return 'Z5';
  return 'Z3';
}

function inferFloor(zone: ZoneCode | 'ENT' | 'SVC'): ZoningNodeItem['floor'] {
  if (zone === 'ENT' || zone === 'Z2') return '1F';
  if (zone === 'SVC' || zone === 'Z5') return 'B1';
  if (zone === 'Z1') return '2F';
  if (zone === 'Z4') return '3F+';
  return '2F';
}

export function parseMermaidToVisual(mermaid: string): {
  nodes: ZoningNodeItem[];
  edges: ZoningEdgeItem[];
} {
  const nodeMap = new Map<string, { id: string; label: string }>();
  const edges: ZoningEdgeItem[] = [];

  const lines = (mermaid || '').split('\n');
  const nodeRe = /([A-Za-z0-9_]+)\s*(?:\(\["([^"]+)"\]\)|\["([^"]+)"\]|\("([^"]+)"\))/g;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('flowchart') || line.startsWith('subgraph') || line === 'end') continue;

    let m: RegExpExecArray | null;
    while ((m = nodeRe.exec(line)) !== null) {
      const id = m[1];
      const lbl = (m[2] || m[3] || m[4] || id).replace(/<br\s*\/?>/gi, ' / ').trim();
      if (!nodeMap.has(id)) {
        nodeMap.set(id, { id, label: lbl });
      }
    }

    // Parse edge: A ==> B, A --- B, A -.- B (with optional |"label"|)
    const edgeMatch = line.match(
      /([A-Za-z0-9_]+)(?:\s*(?:\(\["[^"]*"\]\)|\["[^"]*"\]|\("[^"]*"\)))?\s*(==>|--\>|---|-.-)\s*(?:\|"[^"]*"\|\s*)?([A-Za-z0-9_]+)/
    );
    if (edgeMatch) {
      const from = edgeMatch[1];
      const op = edgeMatch[2];
      const to = edgeMatch[3];
      if (!nodeMap.has(from)) nodeMap.set(from, { id: from, label: from });
      if (!nodeMap.has(to)) nodeMap.set(to, { id: to, label: to });
      const type: ZoningEdgeItem['type'] =
        op === '==>' || op === '-->' ? 'main' : op === '-.-' ? 'controlled' : 'adjacent';
      edges.push({ id: `e_${edges.length}_${from}_${to}`, from, to, type });
    }
  }

  // Fallback if empty
  if (nodeMap.size === 0) {
    const defaults: [string, string][] = [
      ['ENT', '주 진입'],
      ['Z2', '공용·진입 / 로비'],
      ['Z1', '핵심 공간'],
      ['Z3', '지원 공간'],
      ['Z4', '관리·운영'],
      ['Z5', '서비스·설비'],
      ['SVC', '서비스 진입'],
    ];
    defaults.forEach(([id, label]) => nodeMap.set(id, { id, label }));
    edges.push(
      { id: 'e0', from: 'ENT', to: 'Z2', type: 'main' },
      { id: 'e1', from: 'Z2', to: 'Z1', type: 'main' },
      { id: 'e2', from: 'Z1', to: 'Z3', type: 'adjacent' },
      { id: 'e3', from: 'Z4', to: 'Z2', type: 'controlled' },
      { id: 'e4', from: 'SVC', to: 'Z5', type: 'main' },
      { id: 'e5', from: 'Z5', to: 'Z3', type: 'adjacent' }
    );
  }

  // Auto-position nodes cleanly on an 840x440 canvas by zone role
  const zoneCol: Record<ZoningNodeItem['zone'], number> = {
    ENT: 0,
    Z2: 1,
    Z1: 2,
    Z3: 3,
    Z4: 2,
    Z5: 3,
    SVC: 4,
  };
  const colBuckets: Record<number, number> = {};
  const nodes: ZoningNodeItem[] = Array.from(nodeMap.values()).map((item) => {
    const z = inferZone(item.id, item.label);
    const col = zoneCol[z] ?? 2;
    const row = colBuckets[col] || 0;
    colBuckets[col] = row + 1;
    return {
      id: item.id,
      label: item.label,
      zone: z,
      floor: inferFloor(z),
      x: 40 + col * 165,
      y: 55 + row * 125,
    };
  });

  return { nodes, edges };
}

export function visualToMermaid(nodes: ZoningNodeItem[], edges: ZoningEdgeItem[]): string {
  const lines = ['flowchart LR'];
  for (const n of nodes) {
    const safeLabel = n.label.replace(/["#;`]/g, '').replace(/\s*\/\s*/g, '<br/>');
    if (n.zone === 'ENT' || n.zone === 'SVC') {
      lines.push(`    ${n.id}(["${safeLabel}"])`);
    } else {
      lines.push(`    ${n.id}["${safeLabel}"]`);
    }
  }
  for (const e of edges) {
    const op = e.type === 'main' ? '==>' : e.type === 'controlled' ? '-.-' : '---';
    lines.push(`    ${e.from} ${op} ${e.to}`);
  }
  return lines.join('\n');
}

export function ensureVisualZoning(zoning: ZoningInfo): {
  nodes: ZoningNodeItem[];
  edges: ZoningEdgeItem[];
} {
  if (zoning.nodes && zoning.nodes.length > 0) {
    return { nodes: zoning.nodes, edges: zoning.edges || [] };
  }
  return parseMermaidToVisual(zoning.mermaid);
}
