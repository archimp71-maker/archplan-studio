'use strict';
/**
 * ArchPlan Bridge — loopback-only HTTP server (see plugins/BRIDGE_PROTOCOL.md).
 * Hosts (SketchUp / CAD / Revit plugins) pull the 3D scene and command queue,
 * and push selection geometry back. MCP-compatible JSON-RPC at POST /mcp.
 * 100% local: binds 127.0.0.1 only, never contacts the internet.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

let sceneToLisp = null;
try {
  ({ sceneToLisp } = require('./bridgeLisp.cjs'));
} catch {
  sceneToLisp = null;
}

const HOSTS = ['sketchup', 'cad', 'revit'];
const GROUP_IDS = ['site', 'mass', 'zoning', 'program', 'plan', 'study'];
const BASE_PORT = 47800;
const MAX_BODY = 8 * 1024 * 1024;

function createBridge({ appVersion, bridgeDir, onEvent, log }) {
  const state = {
    port: null,
    revision: 0,
    scene: null,
    seq: 0,
    queue: [], // {seq, host, action, groups, clear, revision, createdAt}
    hosts: {}, // host -> {lastSeen, product, pluginVersion, lastAck}
    selections: [], // last selection events
    events: [],
  };
  const say = (...a) => {
    try {
      (log || console.log)('[bridge]', ...a);
    } catch {
      /* ignore */
    }
  };

  function ensureDir() {
    try {
      fs.mkdirSync(bridgeDir, { recursive: true });
    } catch {
      /* ignore */
    }
  }

  function filterScene(groupsParam) {
    if (!state.scene) return null;
    const ids = parseGroups(groupsParam);
    if (!ids) return state.scene;
    return { ...state.scene, groups: state.scene.groups.filter((g) => ids.includes(g.id)) };
  }

  function parseGroups(v) {
    if (!v) return null;
    const arr = (Array.isArray(v) ? v : String(v).split(','))
      .map((s) => String(s).trim())
      .filter((s) => GROUP_IDS.includes(s));
    return arr.length ? arr : null;
  }

  function writeFallbackFiles() {
    if (!state.scene) return;
    ensureDir();
    try {
      fs.writeFileSync(path.join(bridgeDir, 'scene.json'), JSON.stringify(state.scene), 'utf-8');
      if (sceneToLisp) fs.writeFileSync(path.join(bridgeDir, 'scene.lsp'), sceneToLisp(state.scene), 'utf-8');
    } catch (err) {
      say('fallback write failed', String(err));
    }
  }

  function publishScene(scene) {
    if (!scene || typeof scene !== 'object') return { ok: false };
    state.revision += 1;
    state.scene = { ...scene, revision: state.revision, project: { ...(scene.project || {}), appVersion } };
    writeFallbackFiles();
    return { ok: true, revision: state.revision };
  }

  function enqueue(host, action, groups, clear = true) {
    const targets = host === 'all' ? HOSTS : [host];
    const cmds = [];
    for (const h of targets) {
      if (!HOSTS.includes(h)) continue;
      state.seq += 1;
      const cmd = {
        seq: state.seq,
        host: h,
        action: action || 'build',
        groups: parseGroups(groups) || GROUP_IDS.slice(),
        clear: clear !== false,
        revision: state.revision,
        createdAt: Date.now(),
      };
      state.queue.push(cmd);
      cmds.push(cmd);
    }
    // keep queue bounded
    if (state.queue.length > 200) state.queue.splice(0, state.queue.length - 200);
    return cmds;
  }

  function hostStatus() {
    const now = Date.now();
    const out = {};
    for (const h of HOSTS) {
      const s = state.hosts[h];
      const pending = state.queue.filter((c) => c.host === h && !(s && s.lastAckSeq >= c.seq)).length;
      out[h] = {
        connected: !!(s && now - s.lastSeen < 8000),
        lastSeen: s ? s.lastSeen : null,
        product: s ? s.product || '' : '',
        pluginVersion: s ? s.pluginVersion || '' : '',
        lastAck: s ? s.lastAck || null : null,
        pending,
      };
    }
    return out;
  }

  function status() {
    return {
      ok: state.port != null,
      port: state.port,
      revision: state.revision,
      bridgeDir,
      hosts: hostStatus(),
      selections: state.selections.slice(-5),
    };
  }

  function touchHost(host, extra) {
    if (!HOSTS.includes(host)) return;
    const prev = state.hosts[host] || { lastAckSeq: 0 };
    state.hosts[host] = { ...prev, ...extra, lastSeen: Date.now() };
  }

  function handleEvent(evt) {
    if (!evt || typeof evt !== 'object') return { ok: false, error: 'bad event' };
    const host = String(evt.host || '');
    const type = String(evt.type || '');
    if (type === 'hello') touchHost(host, { product: evt.product, pluginVersion: evt.pluginVersion });
    else if (type === 'ack') {
      const prev = state.hosts[host] || {};
      touchHost(host, {
        lastAckSeq: Math.max(prev.lastAckSeq || 0, Number(evt.seq) || 0),
        lastAck: { seq: evt.seq, ok: evt.ok !== false, message: String(evt.message || ''), at: Date.now() },
      });
    } else if (type === 'selection') {
      touchHost(host, {});
      const sel = {
        id: `sel_${Date.now()}`,
        host,
        at: new Date().toISOString(),
        note: String((evt.data && evt.data.note) || ''),
        polylines: sanitizePolylines(evt.data && evt.data.polylines),
      };
      state.selections.push(sel);
      if (state.selections.length > 20) state.selections.shift();
    } else touchHost(host, {});
    const record = { ...evt, receivedAt: Date.now() };
    if (record.data && record.data.polylines) record.data = { ...record.data, polylines: sanitizePolylines(record.data.polylines) };
    state.events.push(record);
    if (state.events.length > 100) state.events.shift();
    try {
      if (onEvent) onEvent(record, status());
    } catch {
      /* ignore */
    }
    return { ok: true };
  }

  function sanitizePolylines(pls) {
    if (!Array.isArray(pls)) return [];
    return pls
      .slice(0, 5000)
      .map((pl) => ({
        closed: !!(pl && pl.closed),
        pts: Array.isArray(pl && pl.pts)
          ? pl.pts
              .slice(0, 20000)
              .map((p) => [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0])
          : [],
      }))
      .filter((pl) => pl.pts.length >= 2);
  }

  // ---------------- MCP (JSON-RPC 2.0) ----------------
  const TOOLS = [
    {
      name: 'get_scene',
      description: 'ArchPlan 3D 씬(대지분석·매스·조닝·스페이스프로그램·평면·스케치 스터디)을 반환합니다. Returns the current BridgeScene.',
      inputSchema: { type: 'object', properties: { groups: { type: 'array', items: { type: 'string', enum: GROUP_IDS } } } },
    },
    {
      name: 'list_hosts',
      description: '연결된 3D 프로그램(SketchUp/CAD/Revit) 상태. Connection status of host plugins.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'build_in_host',
      description: '지정 프로그램에 그룹을 (재)생성합니다. Queue a build command for a host plugin.',
      inputSchema: {
        type: 'object',
        properties: {
          host: { type: 'string', enum: [...HOSTS, 'all'] },
          groups: { type: 'array', items: { type: 'string', enum: GROUP_IDS } },
        },
        required: ['host'],
      },
    },
    {
      name: 'clear_in_host',
      description: '지정 프로그램에서 ArchPlan이 만든 그룹을 지웁니다. Queue a clear command.',
      inputSchema: {
        type: 'object',
        properties: { host: { type: 'string', enum: [...HOSTS, 'all'] }, groups: { type: 'array', items: { type: 'string' } } },
        required: ['host'],
      },
    },
    {
      name: 'get_selections',
      description: '3D 프로그램에서 보내온 선택 형상 목록. Geometry sent back from hosts.',
      inputSchema: { type: 'object', properties: {} },
    },
  ];

  function callTool(name, args) {
    args = args || {};
    switch (name) {
      case 'get_scene':
        return filterScene(args.groups) || { error: 'scene not published yet' };
      case 'list_hosts':
        return hostStatus();
      case 'build_in_host':
        return { queued: enqueue(String(args.host || 'all'), 'build', args.groups, true) };
      case 'clear_in_host':
        return { queued: enqueue(String(args.host || 'all'), 'clear', args.groups, true) };
      case 'get_selections':
        return state.selections;
      default:
        throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
    }
  }

  function handleRpc(msg) {
    const id = msg && msg.id !== undefined ? msg.id : null;
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    try {
      switch (msg && msg.method) {
        case 'initialize':
          return reply({
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'archplan-bridge', version: appVersion },
          });
        case 'notifications/initialized':
          return null;
        case 'ping':
          return reply({});
        case 'tools/list':
          return reply({ tools: TOOLS });
        case 'tools/call': {
          const p = msg.params || {};
          const data = callTool(p.name, p.arguments);
          return reply({ content: [{ type: 'text', text: JSON.stringify(data) }], isError: false });
        }
        default:
          return fail(-32601, `Method not found: ${msg && msg.method}`);
      }
    } catch (err) {
      return fail(err.code || -32603, String(err.message || err));
    }
  }

  // ---------------- HTTP ----------------
  function send(res, code, body, type = 'application/json; charset=utf-8') {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf-8');
    res.writeHead(code, { 'content-type': type, 'content-length': buf.length, 'cache-control': 'no-store' });
    res.end(buf);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) {
          reject(new Error('body too large'));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8').replace(/^\uFEFF/, '')));
      req.on('error', reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    // Reject anything not from loopback (defence in depth — we only bind 127.0.0.1).
    const ra = req.socket.remoteAddress || '';
    if (!(ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1')) return send(res, 403, { ok: false });
    // Reject browser-originated cross-site requests (plugins never send Origin).
    if (req.headers.origin) return send(res, 403, { ok: false, error: 'origin not allowed' });
    let url;
    try {
      url = new URL(req.url, 'http://127.0.0.1');
    } catch {
      return send(res, 400, { ok: false });
    }
    const p = url.pathname;
    try {
      if (req.method === 'GET' && p === '/health') {
        return send(res, 200, { ok: true, app: 'ArchPlan Studio', version: appVersion, revision: state.revision, port: state.port });
      }
      if (req.method === 'GET' && p === '/scene') {
        const sc = filterScene(url.searchParams.get('groups'));
        if (!sc) return send(res, 404, { ok: false, error: 'scene not published yet — ArchPlan에서 프로젝트를 먼저 여세요' });
        return send(res, 200, sc);
      }
      if (req.method === 'GET' && p === '/scene.lsp') {
        const sc = filterScene(url.searchParams.get('groups'));
        if (!sc || !sceneToLisp) return send(res, 404, 'nil', 'text/plain; charset=utf-8');
        return send(res, 200, sceneToLisp(sc, parseGroups(url.searchParams.get('groups')) || undefined), 'text/plain; charset=utf-8');
      }
      if (req.method === 'GET' && p === '/poll') {
        const host = String(url.searchParams.get('host') || '');
        const after = Number(url.searchParams.get('after') || 0) || 0;
        const isNew = !state.hosts[host];
        touchHost(host, {});
        if (isNew && onEvent) {
          try {
            onEvent({ host, type: 'poll', receivedAt: Date.now() }, status());
          } catch {
            /* ignore */
          }
        }
        const commands = state.queue.filter((c) => c.host === host && c.seq > after);
        return send(res, 200, { revision: state.revision, commands });
      }
      if (req.method === 'POST' && p === '/event') {
        const body = await readBody(req);
        let evt;
        try {
          evt = JSON.parse(body);
        } catch {
          return send(res, 400, { ok: false, error: 'invalid json' });
        }
        return send(res, 200, handleEvent(evt));
      }
      if (req.method === 'POST' && p === '/mcp') {
        const body = await readBody(req);
        let msg;
        try {
          msg = JSON.parse(body);
        } catch {
          return send(res, 200, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
        }
        if (Array.isArray(msg)) {
          const out = msg.map(handleRpc).filter(Boolean);
          return send(res, 200, out);
        }
        const out = handleRpc(msg);
        if (!out) return send(res, 202, '');
        return send(res, 200, out);
      }
      return send(res, 404, { ok: false, error: 'not found' });
    } catch (err) {
      return send(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  });

  function start() {
    return new Promise((resolve) => {
      let port = BASE_PORT;
      const tryListen = () => {
        server.once('error', (err) => {
          if (err && err.code === 'EADDRINUSE' && port < BASE_PORT + 9) {
            port += 1;
            tryListen();
          } else {
            say('listen failed', String(err));
            resolve(null);
          }
        });
        server.listen(port, '127.0.0.1', () => {
          state.port = port;
          ensureDir();
          try {
            fs.writeFileSync(path.join(bridgeDir, 'port.txt'), String(port), 'utf-8');
          } catch {
            /* ignore */
          }
          say('listening on 127.0.0.1:' + port);
          resolve(port);
        });
      };
      tryListen();
    });
  }

  function stop() {
    try {
      server.close();
    } catch {
      /* ignore */
    }
    try {
      const pf = path.join(bridgeDir, 'port.txt');
      if (fs.existsSync(pf) && fs.readFileSync(pf, 'utf-8').trim() === String(state.port)) fs.unlinkSync(pf);
    } catch {
      /* ignore */
    }
  }

  return { start, stop, publishScene, enqueue, status, callTool, handleRpc, tools: TOOLS };
}

module.exports = { createBridge, HOSTS, GROUP_IDS, BASE_PORT };
