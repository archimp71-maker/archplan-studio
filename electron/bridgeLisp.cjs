'use strict';
/**
 * Serializes a BridgeScene (plugins/BRIDGE_PROTOCOL.md §5) into a single AutoLISP
 * s-expression readable by AutoCAD / ZWCAD / BricsCAD `(read str)`.
 * Zero dependencies, UTF-8 Korean preserved.
 */

function escStr(s) {
  return String(s == null ? '' : s)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

function lstr(s) {
  return `"${escStr(s)}"`;
}

function lnum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0.000';
  const s = n.toFixed(3);
  return s === '-0.000' ? '0.000' : s;
}

function pt3(p) {
  return `(${lnum(p[0])} ${lnum(p[1])} ${lnum(p[2] || 0)})`;
}

function pt2(p) {
  return `(${lnum(p[0])} ${lnum(p[1])})`;
}

function itemToLisp(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.t === 'pline' && Array.isArray(item.pts) && item.pts.length >= 2) {
    const pts = item.pts.map(pt3).join(' ');
    return `("pline" ${item.closed ? 1 : 0} (${pts}))`;
  }
  if (item.t === 'prism' && Array.isArray(item.pts) && item.pts.length >= 3) {
    const pts = item.pts.map(pt2).join(' ');
    return `("prism" (${pts}) ${lnum(item.z0)} ${lnum(item.z1)} ${lstr(item.name || '')})`;
  }
  if (item.t === 'text' && Array.isArray(item.at) && item.text) {
    return `("text" ${pt3(item.at)} ${lnum(item.h || 0.8)} ${lstr(item.text)})`;
  }
  return null;
}

function layerToLisp(layer) {
  const rgb = Array.isArray(layer.color) ? layer.color : [80, 80, 80];
  const aci = Math.max(1, Math.min(255, Math.round(Number(layer.aci) || 7)));
  const items = (Array.isArray(layer.items) ? layer.items : [])
    .map(itemToLisp)
    .filter(Boolean);
  const head = `${lstr(layer.name || 'AP_MISC')} ${aci} ${Math.round(rgb[0] || 0)} ${Math.round(rgb[1] || 0)} ${Math.round(rgb[2] || 0)}`;
  return items.length ? `(${head}\n      ${items.join('\n      ')})` : `(${head})`;
}

function groupToLisp(grp) {
  const layers = (Array.isArray(grp.layers) ? grp.layers : []).map(layerToLisp);
  const head = `${lstr(grp.id)} ${lstr(grp.label || grp.id)}`;
  return layers.length ? `(${head}\n    ${layers.join('\n    ')})` : `(${head})`;
}

function sceneToLisp(scene, groupIds) {
  if (!scene || typeof scene !== 'object') return 'nil';
  const filter = Array.isArray(groupIds) && groupIds.length ? new Set(groupIds) : null;
  const groups = (Array.isArray(scene.groups) ? scene.groups : [])
    .filter((g) => !filter || filter.has(g.id))
    .map(groupToLisp);
  const rev = Math.round(Number(scene.revision) || 0);
  const proj = (scene.project && scene.project.name) || 'ArchPlan';
  return `(("revision" . ${rev})\n ("project" . ${lstr(proj)})\n ("groups"${groups.length ? '\n  ' + groups.join('\n  ') : ''}))\n`;
}

module.exports = { sceneToLisp };
