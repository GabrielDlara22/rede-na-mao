// Interface da Rede na Mão: área de montagem (SVG), painel de configuração, terminal e missões.
import { TYPES, ISP, PUBLIC, createDevice, connect, emptyTopo, dev, linkAt, removeDevice, hostConf, endpoints, refreshLeases, renew, ping, problems, lookup, clone, cidr } from '../core/net.js';
import { parseIp, maskPrefix } from '../core/ip.js';
import { run } from '../core/terminal.js';
import { MISSIONS, progress } from '../core/missions.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STORE = 'rede-na-mao.v1';
const SEP = '§';

// ------------------------------------------------------------------ estado
const S = { current: 'cabo', saves: {}, done: {}, hints: {}, sel: null, tool: 'select', pick: null, term: null };
let T = emptyTopo();

function load() {
  try { Object.assign(S, JSON.parse(localStorage.getItem(STORE)) ?? {}); } catch { /* começa do zero */ }
  S.sel = null; S.pick = null; S.term = null; S.tool = 'select';
  T = S.saves[S.current] ? S.saves[S.current] : fresh(S.current);
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    S.saves[S.current] = T;
    try { localStorage.setItem(STORE, JSON.stringify({ current: S.current, saves: S.saves, done: S.done, hints: S.hints })); } catch { /* sem espaço */ }
  }, 150);
}
const mission = () => MISSIONS.find((m) => m.id === S.current) ?? null;
const fresh = (id) => { const m = MISSIONS.find((x) => x.id === id); return m ? m.build() : emptyTopo(); };

function openMission(id) {
  S.saves[S.current] = T;
  S.current = id;
  T = S.saves[id] ?? fresh(id);
  S.sel = null; S.pick = null;
  closeTerm();
  refreshLeases(T);
  renderAll();
  save();
}

/** Toda mudança passa por aqui: DHCP se atualiza, tela redesenha, missão confere e salva. */
function changed({ panel = true } = {}) {
  refreshLeases(T);
  renderCanvas();
  renderProblems();
  renderMission();
  if (panel) schedulePanel();
  save();
}

// ------------------------------------------------------------------ ícones
const ICONS = {
  pc: '<rect x="-22" y="-20" width="44" height="30" rx="3" fill="#1c3550" stroke="#6fb6ff" stroke-width="2"/><rect x="-18" y="-16" width="36" height="22" fill="#0e2236"/><path d="M -6 10 L 6 10 L 9 18 L -9 18 Z" fill="#6fb6ff"/>',
  notebook: '<rect x="-18" y="-18" width="36" height="24" rx="3" fill="#1c3550" stroke="#6fb6ff" stroke-width="2"/><rect x="-14" y="-14" width="28" height="16" fill="#0e2236"/><path d="M -24 8 L 24 8 L 20 15 L -20 15 Z" fill="#6fb6ff"/>',
  server: '<rect x="-14" y="-24" width="28" height="46" rx="3" fill="#1d2f2a" stroke="#3ddc97" stroke-width="2"/><path d="M -9 -14 H 9 M -9 -6 H 9 M -9 2 H 9" stroke="#3ddc97" stroke-width="2"/><circle cx="6" cy="13" r="2.5" fill="#3ddc97"/>',
  printer: '<rect x="-12" y="-22" width="24" height="12" fill="#e8edf3"/><rect x="-22" y="-12" width="44" height="22" rx="4" fill="#3a2f1d" stroke="#ffb02e" stroke-width="2"/><rect x="-12" y="4" width="24" height="14" fill="#e8edf3"/><circle cx="14" cy="-5" r="2.5" fill="#3ddc97"/>',
  switch: '<rect x="-30" y="-12" width="60" height="24" rx="4" fill="#132a3f" stroke="#2aa3ff" stroke-width="2"/><g fill="#2aa3ff">' + [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${-25 + i * 6.4}" y="-4" width="4.5" height="5" rx="1"/>`).join('') + '</g><path d="M -18 -18 L 18 -18 M 12 -22 L 18 -18 L 12 -14 M -18 18 L 18 18 M -12 14 L -18 18 L -12 22" stroke="#7cc4ff" stroke-width="2" fill="none"/>',
  router: '<ellipse cx="0" cy="6" rx="26" ry="11" fill="#2a1d3f"/><rect x="-26" y="-8" width="52" height="14" fill="#2a1d3f"/><ellipse cx="0" cy="-8" rx="26" ry="11" fill="#3b2a58" stroke="#b77cff" stroke-width="2"/><path d="M -14 -8 L -4 -8 M -8 -12 L -4 -8 L -8 -4 M 14 -8 L 4 -8 M 8 -12 L 4 -8 L 8 -4 M 0 -16 L 0 -12 M 0 0 L 0 -4" stroke="#e6d6ff" stroke-width="2" fill="none"/>',
  internet: '<path d="M -26 10 C -36 10 -36 -6 -24 -6 C -24 -20 -6 -24 0 -12 C 6 -22 24 -18 22 -4 C 34 -4 34 12 22 12 Z" fill="#1d2633" stroke="#8fa1b5" stroke-width="2"/><text class="ico" x="0" y="5" fill="#8fa1b5" text-anchor="middle">WAN</text>',
};
const icon = (type, size = 56) => `<svg viewBox="-30 -26 60 52" width="${size}" height="${size}">${ICONS[type]}</svg>`;

// ------------------------------------------------------------------ área de montagem
const svg = () => $('#canvas');
const VLAN_COLORS = { 1: '#7c8a9a', 10: '#2aa3ff', 20: '#ffb02e', 30: '#3ddc97', 40: '#ff6bd6', 50: '#ff5c6c' };
const vlanColor = (v) => VLAN_COLORS[v] ?? `hsl(${(v * 47) % 360} 70% 60%)`;

function linkStyle(l) {
  for (const end of [l.a, l.b]) {
    const d = dev(T, end.dev);
    if (d?.type === 'switch') {
      const p = d.ports[end.port];
      if (p.mode === 'trunk') return { trunk: true };
      return { color: vlanColor(Number(p.vlan)), vlan: Number(p.vlan) };
    }
  }
  return { color: '#7c8a9a' };
}

function label(d) {
  if (TYPES[d.type].host) {
    const c = hostConf(d);
    if (!c) return { text: d.ipMode === 'dhcp' ? 'DHCP: sem IP' : 'sem IP', cls: 'none' };
    return { text: c.ip, cls: c.apipa ? 'none' : d.ipMode === 'dhcp' ? 'dhcp' : '' };
  }
  if (d.type === 'router') { const ips = Object.values(d.ifaces).filter((f) => f.ip).length + Object.values(d.ifaces).reduce((s, f) => s + (f.subs?.length ?? 0), 0); return { text: ips ? `${ips} IP${ips > 1 ? 's' : ''}` : 'sem IP', cls: ips ? '' : 'none' }; }
  if (d.type === 'switch') { const v = new Set(Object.values(d.ports).map((p) => Number(p.vlan))); return { text: `VLAN ${[...v].sort((a, b) => a - b).join(', ')}`, cls: '' }; }
  return { text: ISP.ip, cls: '' };
}

function renderCanvas() {
  const probs = new Set(problems(T).filter((p) => p.level === 'bad').map((p) => p.dev));
  const L = [];
  for (const l of T.links) {
    const A = dev(T, l.a.dev), B = dev(T, l.b.dev);
    if (!A || !B) continue;
    const st = linkStyle(l);
    const sel = S.sel?.kind === 'link' && S.sel.id === l.id;
    L.push(`<g data-link="${l.id}"><line class="link-hit" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/><line class="link ${st.trunk ? 'trunk' : ''} ${sel ? 'sel' : ''}" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" ${st.trunk ? '' : `stroke="${st.color}"`}/>`);
    for (const [P, Q, end] of [[A, B, l.a], [B, A, l.b]]) {
      const len = Math.hypot(Q.x - P.x, Q.y - P.y) || 1;
      const down = Q.y - P.y > Math.abs(Q.x - P.x) * 0.5; // descendo: passa por cima do nome do equipamento
      const k = Math.min(0.45, (down ? 104 : 68) / len);
      L.push(`<text class="port" x="${P.x + (Q.x - P.x) * k}" y="${P.y + (Q.y - P.y) * k + 4}">${esc(end.port)}</text>`);
    }
    L.push('</g>');
  }
  for (const d of T.devices) {
    const lb = label(d);
    const cls = ['dev', S.sel?.kind === 'dev' && S.sel.id === d.id ? 'selected' : '', S.pick === d.id ? 'pick' : ''].join(' ');
    L.push(`<g class="${cls}" data-dev="${d.id}" transform="translate(${d.x} ${d.y})"><rect class="sel" x="-52" y="-44" width="104" height="124" rx="12"/><g transform="scale(1.6)">${ICONS[d.type]}</g><text y="56">${esc(d.name)}</text><text class="ip ${lb.cls}" y="74">${esc(lb.text)}</text>${probs.has(d.id) ? '<circle class="badge" cx="40" cy="-32" r="9"/><text x="40" y="-27" font-size="13" fill="#fff">!</text>' : ''}</g>`);
  }
  L.push('<g id="fx"></g>');
  if (!T.devices.length) L.push('<text x="600" y="310" text-anchor="middle" fill="#5d7189" font-size="18">Adicione equipamentos pela lista da esquerda</text>');
  svg().innerHTML = L.join('');
  if (!drag) fitView();
}

/** Enquadra a rede na área (com folga), sem deixar pequena demais quando há poucos equipamentos. */
function fitView() {
  if (!T.devices.length) return svg().setAttribute('viewBox', '0 0 1200 620');
  const xs = T.devices.map((d) => d.x), ys = T.devices.map((d) => d.y);
  let x0 = Math.min(...xs) - 120, x1 = Math.max(...xs) + 120, y0 = Math.min(...ys) - 90, y1 = Math.max(...ys) + 120;
  const w = Math.max(760, x1 - x0), h = Math.max(440, y1 - y0);
  x0 -= (w - (x1 - x0)) / 2; y0 -= (h - (y1 - y0)) / 2;
  svg().setAttribute('viewBox', `${Math.round(x0)} ${Math.round(y0)} ${Math.round(w)} ${Math.round(h)}`);
}

function renderProblems() {
  const p = problems(T);
  $('#problems').innerHTML = p.slice(0, 6).map((x) => `<div class="${x.level}">${x.level === 'bad' ? '⛔' : '⚠️'} ${esc(x.text)}</div>`).join('');
}

// ------------------------------------------------------------------ interações na área
const toSvg = (e) => { const p = svg().createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg().getScreenCTM().inverse()); };
let drag = null;
let lastDown = { id: null, at: 0 };

function bindCanvas() {
  const c = svg();
  c.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('[data-dev]'), lk = e.target.closest('[data-link]');
    if (g) {
      const d = dev(T, g.dataset.dev);
      if (S.tool === 'cable') return pickCable(d);
      if (S.tool === 'ping') return pickPing(d);
      const now = performance.now();
      if (lastDown.id === d.id && now - lastDown.at < 380 && TYPES[d.type].host) { lastDown = { id: null, at: 0 }; return openTerm(d.id); } // duplo clique
      lastDown = { id: d.id, at: now };
      select({ kind: 'dev', id: d.id });
      const p = toSvg(e);
      drag = { d, dx: p.x - d.x, dy: p.y - d.y, moved: false };
      c.setPointerCapture(e.pointerId);
    } else if (lk) select({ kind: 'link', id: lk.dataset.link });
    else { select(null); S.pick = null; renderCanvas(); }
  });
  c.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = toSvg(e);
    drag.d.x = Math.round(Math.max(-400, Math.min(1600, p.x - drag.dx)));
    drag.d.y = Math.round(Math.max(-300, Math.min(1000, p.y - drag.dy)));
    drag.moved = true;
    renderCanvas();
  });
  c.addEventListener('pointerup', () => { const moved = drag?.moved; drag = null; if (moved) { renderCanvas(); save(); } });
  document.addEventListener('keydown', (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); deleteSel(); }
    if (e.key === 'Escape') { setTool('select'); select(null); }
  });
}

function select(sel) { S.sel = sel; renderCanvas(); renderPanel(); }

function deleteSel() {
  if (!S.sel) return;
  if (S.sel.kind === 'dev') { if (S.term?.id === S.sel.id) closeTerm(); removeDevice(T, S.sel.id); }
  else T.links = T.links.filter((l) => l.id !== S.sel.id);
  S.sel = null;
  changed();
}

function setTool(tool) {
  S.tool = tool; S.pick = null;
  document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === tool));
  $('#toolStatus').textContent = { select: 'Arraste para mover. Dois cliques num computador abrem o terminal.', cable: 'Clique no primeiro equipamento e depois no segundo.', ping: 'Clique na origem e depois no destino do ping.' }[tool];
  renderCanvas();
}

function pickCable(d) {
  if (!S.pick) { S.pick = d.id; $('#toolStatus').textContent = `Ligando ${d.name}… agora clique no outro equipamento.`; return renderCanvas(); }
  const r = connect(T, S.pick, d.id);
  S.pick = null;
  if (r.error) { toast(r.error); renderCanvas(); }
  else { toast(`Cabo ligado: ${dev(T, r.link.a.dev).name} (${r.link.a.port}) ↔ ${d.name} (${r.link.b.port})`); changed(); }
  $('#toolStatus').textContent = 'Clique no primeiro equipamento e depois no segundo.';
}

function targetIp(d) {
  if (TYPES[d.type].host) return hostConf(d)?.ip;
  if (d.type === 'router') return endpoints(T).find((e) => e.dev === d.id)?.ip;
  if (d.type === 'internet') return '8.8.8.8';
  return null;
}

function pickPing(d) {
  if (!S.pick) {
    if (d.type === 'switch' || d.type === 'internet') return toast('O ping sai de um computador ou roteador.');
    S.pick = d.id; $('#toolStatus').textContent = `Ping a partir de ${d.name}… agora clique no destino.`; return renderCanvas();
  }
  const from = dev(T, S.pick);
  S.pick = null;
  const ip = targetIp(d);
  if (d.type === 'switch') { toast('Switch comum não tem IP: escolha um computador, roteador ou a internet.'); return renderCanvas(); }
  if (!ip) { toast(`${d.name} não tem IP.`); return renderCanvas(); }
  const r = ping(T, from.id, ip);
  renderCanvas();
  animate(from.id, r);
  toast(r.ok ? `✅ ${from.name} → ${d.name} (${ip}): respondeu!` : `❌ ${from.name} → ${d.name} (${ip}): ${r.reason}`, r.ok ? 2600 : 7000);
  $('#toolStatus').textContent = 'Clique na origem e depois no destino do ping.';
}

// ------------------------------------------------------------------ animação do pacote
function physPath(a, b) {
  if (a === b) return [a];
  const prev = new Map([[a, null]]), q = [a];
  while (q.length) {
    const x = q.shift();
    for (const l of T.links) {
      const y = l.a.dev === x ? l.b.dev : l.b.dev === x ? l.a.dev : null;
      if (!y || prev.has(y)) continue;
      if (y !== b && dev(T, y)?.type !== 'switch') continue;
      prev.set(y, x);
      if (y === b) { const out = [b]; let k = x; while (k) { out.unshift(k); k = prev.get(k); } return out; }
      q.push(y);
    }
  }
  return [a, b];
}

function animate(fromId, r) {
  const stops = [fromId, ...r.hops.map((h) => h.dev).filter((id, i, arr) => id !== arr[i - 1])];
  if (!r.ok && r.at && stops[stops.length - 1] !== r.at.id && r.at.id !== fromId) stops.push(r.at.id);
  let path = [fromId];
  for (let i = 1; i < stops.length; i++) path = path.concat(physPath(stops[i - 1], stops[i]).slice(1));
  if (r.ok) path = path.concat([...path].reverse().slice(1));
  const pts = path.map((id) => dev(T, id)).filter(Boolean);
  const fx = $('#fx');
  if (!fx || pts.length < 1) return;
  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  dot.setAttribute('class', 'packet');
  dot.innerHTML = '<rect x="-11" y="-8" width="22" height="16" rx="3" fill="#ffe08a" stroke="#7a5a00"/><path d="M -11 -8 L 0 2 L 11 -8" fill="none" stroke="#7a5a00"/>';
  fx.appendChild(dot);
  const seg = 320, total = Math.max(1, pts.length - 1) * seg, t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / total);
    const f = k * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i;
    const A = pts[Math.max(0, i)], B = pts[Math.min(pts.length - 1, i + 1)] ?? A;
    dot.setAttribute('transform', `translate(${A.x + (B.x - A.x) * u} ${A.y - 46 + (B.y - A.y) * u}) scale(1.3)`);
    if (k < 1) requestAnimationFrame(step);
    else {
      const end = pts[pts.length - 1];
      dot.innerHTML = r.ok ? '<circle r="13" fill="#3ddc97"/><path d="M -6 0 L -2 5 L 7 -5" stroke="#04111f" stroke-width="3" fill="none"/>' : '<circle r="13" fill="#ff5c6c"/><path d="M -5 -5 L 5 5 M 5 -5 L -5 5" stroke="#fff" stroke-width="3"/>';
      dot.setAttribute('transform', `translate(${end.x} ${end.y - 46}) scale(1.3)`);
      setTimeout(() => dot.remove(), 1600);
    }
  };
  requestAnimationFrame(step);
}

// ------------------------------------------------------------------ painel da direita
let panelTimer;
function schedulePanel() {
  clearTimeout(panelTimer);
  panelTimer = setTimeout(() => {
    const key = document.activeElement?.dataset?.bind ?? document.activeElement?.id;
    renderPanel();
    if (key) { const el = document.querySelector(`#panel [data-bind="${CSS.escape(key)}"], #panel #${CSS.escape(key)}`); el?.focus(); }
  }, 0);
}

const inp = (bind, value, ph = '', cls = '') => `<input data-bind="${esc(bind)}" value="${esc(value ?? '')}" placeholder="${esc(ph)}" class="${cls}" autocomplete="off" spellcheck="false">`;
const ipCls = (v, allowEmpty = true) => (!v && allowEmpty) || parseIp(v) !== null ? '' : 'err';
const maskCls = (v) => (maskPrefix(v) !== null ? '' : 'err');
const field = (labelTxt, html) => `<label class="f"><span>${labelTxt}</span>${html}</label>`;
const peer = (id, port) => { const l = linkAt(T, id, port); if (!l) return '—'; const o = l.a.dev === id && l.a.port === port ? l.b : l.a; return `${esc(dev(T, o.dev)?.name)} (${esc(o.port)})`; };

function renderPanel() {
  const p = $('#panel');
  if (!S.sel) {
    p.innerHTML = `<h3>Configuração</h3><p class="empty">Clique num equipamento para configurar. Clique num cabo para ver as portas.<br><br>Dica: dois cliques num computador abrem o terminal.</p>`;
    return;
  }
  if (S.sel.kind === 'link') {
    const l = T.links.find((x) => x.id === S.sel.id);
    if (!l) { S.sel = null; return renderPanel(); }
    const end = (e, k) => { const d = dev(T, e.dev); const opts = TYPES[d.type].ports.filter((x) => x === e.port || !linkAt(T, d.id, x)); return field(esc(d.name), `<select data-linkport="${k}">${opts.map((o) => `<option ${o === e.port ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`); };
    p.innerHTML = `<h3>🔌 Cabo</h3>${end(l.a, 'a')}${end(l.b, 'b')}<button class="btn danger" data-pact="del">Remover cabo</button>`;
    return;
  }
  const d = dev(T, S.sel.id);
  if (!d) { S.sel = null; return renderPanel(); }
  const head = `<h3>${icon(d.type, 28)} ${esc(TYPES[d.type].label)}</h3>${d.type === 'internet' ? '' : field('Nome', inp('name', d.name))}`;
  let body = '';
  if (TYPES[d.type].host) body = hostPanel(d);
  else if (d.type === 'switch') body = switchPanel(d);
  else if (d.type === 'router') body = routerPanel(d);
  else body = internetPanel();
  p.innerHTML = head + body + `<p><button class="btn danger" data-pact="delDev">Excluir ${esc(d.name)}</button></p>`;
}

function hostPanel(d) {
  const c = hostConf(d);
  const now = `<div class="now">${c ? `IP ${esc(c.ip)} / ${esc(c.mask)}<br>Gateway ${esc(c.gw || '—')}<br>DNS ${esc(c.dns || '—')}${c.server ? `<br>DHCP de ${esc(c.server)}` : ''}${c.apipa ? '<br>⚠️ ninguém respondeu ao DHCP' : ''}` : 'Sem IP no momento'}</div>`;
  let h = `${now}<div class="f"><span>Endereço IP</span><div class="seg"><button data-pact="mode" data-v="static" aria-pressed="${d.ipMode !== 'dhcp'}">Fixo</button><button data-pact="mode" data-v="dhcp" aria-pressed="${d.ipMode === 'dhcp'}">Automático (DHCP)</button></div></div>`;
  if (d.ipMode !== 'dhcp') {
    h += `<div class="two">${field('IP', inp('ip', d.ip, '192.168.0.10', ipCls(d.ip)))}${field('Máscara', inp('mask', d.mask, '255.255.255.0', maskCls(d.mask)))}</div>`;
    h += `<div class="two">${field('Gateway padrão', inp('gw', d.gw, '192.168.0.1', ipCls(d.gw)))}${field('DNS', inp('dns', d.dns, '192.168.0.5', ipCls(d.dns)))}</div>`;
  } else h += `<p><button class="btn small" data-pact="renew">🔄 Pedir IP de novo (ipconfig /renew)</button></p>`;
  h += `<p><button class="btn" data-pact="term">⌨️ Abrir terminal</button></p>`;
  if (d.type === 'server') h += serverPanel(d);
  return h;
}

function serverPanel(d) {
  const sv = d.services;
  const chk = (bind, on, txt) => `<label class="switchrow"><input type="checkbox" data-bool="${bind}" ${on ? 'checked' : ''}> ${txt}</label>`;
  let h = `<div class="box"><h4>🌐 DNS <small>traduz nomes em IPs</small></h4>${chk(`services${SEP}dns${SEP}on`, sv.dns.on, 'Serviço de DNS ligado')}`;
  h += `<table class="grid"><tr><th>Nome</th><th>IP</th><th></th></tr>${sv.dns.records.map((r, i) => `<tr><td>${inp(`services${SEP}dns${SEP}records${SEP}${i}${SEP}name`, r.name)}</td><td>${inp(`services${SEP}dns${SEP}records${SEP}${i}${SEP}ip`, r.ip, '', ipCls(r.ip, false))}</td><td><button class="btn small" data-pact="delRec" data-i="${i}">✕</button></td></tr>`).join('')}</table>`;
  h += `<p><button class="btn small" data-pact="addRec">+ Registro</button></p>${field('Encaminhador (para nomes da internet)', inp(`services${SEP}dns${SEP}forwarder`, sv.dns.forwarder, '8.8.8.8', ipCls(sv.dns.forwarder)))}</div>`;
  h += `<div class="box"><h4>📦 DHCP <small>entrega IP automático</small></h4>${chk(`services${SEP}dhcp${SEP}on`, sv.dhcp.on, 'Serviço de DHCP ligado')}${poolsHtml(`services${SEP}dhcp${SEP}pools`, sv.dhcp.pools)}</div>`;
  h += `<div class="box"><h4>🖥️ Web <small>sites internos</small></h4>${chk(`services${SEP}web${SEP}on`, sv.web.on, 'Servidor web ligado')}${field('Título do site', inp(`services${SEP}web${SEP}title`, sv.web.title))}</div>`;
  h += `<div class="box"><h4>📁 Arquivos <small>\\\\${esc(d.name)}\\pasta</small></h4>${chk(`services${SEP}files${SEP}on`, sv.files.on, 'Compartilhamento ligado')}`;
  h += sv.files.shares.map((s, i) => `<div class="two">${field('Pasta', inp(`services${SEP}files${SEP}shares${SEP}${i}${SEP}name`, s.name))}${field('Arquivos (separe por vírgula)', `<input data-files="${i}" value="${esc(s.files.join(', '))}">`)}</div>`).join('');
  h += `<p><button class="btn small" data-pact="addShare">+ Pasta</button></p></div>`;
  return h;
}

function poolsHtml(base, pools) {
  let h = pools.map((p, i) => `<div class="box"><h4>Escopo ${i + 1} <button class="btn small" data-pact="delPool" data-base="${esc(base)}" data-i="${i}">✕</button></h4>
    <div class="two">${field('Rede', inp(`${base}${SEP}${i}${SEP}net`, p.net, '192.168.0.0', ipCls(p.net, false)))}${field('Máscara', inp(`${base}${SEP}${i}${SEP}mask`, p.mask, '255.255.255.0', maskCls(p.mask)))}</div>
    <div class="two">${field('Primeiro IP', inp(`${base}${SEP}${i}${SEP}start`, p.start, '192.168.0.100', ipCls(p.start, false)))}${field('Último IP', inp(`${base}${SEP}${i}${SEP}end`, p.end, '192.168.0.200', ipCls(p.end, false)))}</div>
    <div class="two">${field('Gateway', inp(`${base}${SEP}${i}${SEP}gw`, p.gw, '192.168.0.1', ipCls(p.gw)))}${field('DNS', inp(`${base}${SEP}${i}${SEP}dns`, p.dns, '8.8.8.8', ipCls(p.dns)))}</div></div>`).join('');
  return h + `<p><button class="btn small" data-pact="addPool" data-base="${esc(base)}">+ Escopo DHCP</button></p>`;
}

function switchPanel(d) {
  let h = `<div class="box"><h4>VLANs <small>redes virtuais neste switch</small></h4><table class="grid"><tr><th>ID</th><th>Nome</th><th></th></tr>${d.vlans.map((v, i) => `<tr><td class="mono">${v.id}</td><td>${v.id === 1 ? 'default' : inp(`vlans${SEP}${i}${SEP}name`, v.name)}</td><td>${v.id === 1 ? '' : `<button class="btn small" data-pact="delVlan" data-i="${i}">✕</button>`}</td></tr>`).join('')}</table>
    <div class="two" style="margin-top:8px"><input id="newVlanId" placeholder="ID (ex.: 10)" inputmode="numeric"><input id="newVlanName" placeholder="Nome (ex.: FINANCEIRO)"></div><p><button class="btn small" data-pact="addVlan">+ Criar VLAN</button></p></div>`;
  const vlanIds = [...new Set([1, ...d.vlans.map((v) => Number(v.id)), ...Object.values(d.ports).map((p) => Number(p.vlan))])].sort((a, b) => a - b);
  h += `<div class="box"><h4>Portas <small>access = uma VLAN, trunk = todas</small></h4><table class="grid"><tr><th>Porta</th><th>Ligada em</th><th>Modo</th><th>VLAN</th></tr>`;
  for (const [port, cfg] of Object.entries(d.ports)) {
    h += `<tr><td class="mono">${port}</td><td>${peer(d.id, port)}</td><td><select data-bind="ports${SEP}${port}${SEP}mode"><option value="access" ${cfg.mode === 'access' ? 'selected' : ''}>access</option><option value="trunk" ${cfg.mode === 'trunk' ? 'selected' : ''}>trunk</option></select></td>
      <td>${cfg.mode === 'trunk' ? '<span class="muted">todas</span>' : `<select data-bind="ports${SEP}${port}${SEP}vlan" data-num>${vlanIds.map((v) => `<option value="${v}" ${Number(cfg.vlan) === v ? 'selected' : ''}>${v}</option>`).join('')}</select>`}</td></tr>`;
  }
  return h + '</table></div>';
}

function routerPanel(d) {
  let h = '';
  for (const [port, f] of Object.entries(d.ifaces)) {
    h += `<div class="box"><h4>Porta ${esc(port)} <small>${peer(d.id, port)}</small></h4><div class="two">${field('IP', inp(`ifaces${SEP}${port}${SEP}ip`, f.ip, '192.168.0.1', ipCls(f.ip)))}${field('Máscara', inp(`ifaces${SEP}${port}${SEP}mask`, f.mask, '255.255.255.0', maskCls(f.mask)))}</div>`;
    if (f.subs.length) h += `<table class="grid"><tr><th>Sub</th><th>VLAN</th><th>IP</th><th>Máscara</th><th></th></tr>${f.subs.map((s, i) => `<tr><td class="mono">${esc(port)}.${s.vlan}</td><td>${inp(`ifaces${SEP}${port}${SEP}subs${SEP}${i}${SEP}vlan`, s.vlan, '', 'narrow')}</td><td>${inp(`ifaces${SEP}${port}${SEP}subs${SEP}${i}${SEP}ip`, s.ip, '', ipCls(s.ip, false))}</td><td>${inp(`ifaces${SEP}${port}${SEP}subs${SEP}${i}${SEP}mask`, s.mask, '', maskCls(s.mask))}</td><td><button class="btn small" data-pact="delSub" data-port="${esc(port)}" data-i="${i}">✕</button></td></tr>`).join('')}</table>`;
    h += `<p><button class="btn small" data-pact="addSub" data-port="${esc(port)}">+ Subinterface de VLAN</button></p></div>`;
  }
  // tabela de rotas
  const rows = endpoints(T).filter((e) => e.dev === d.id).map((e) => `<tr><td class="mono">${cidr(e.ip, e.mask)}</td><td>conectada</td><td class="mono">${esc(e.port)}${e.vlan ? `.${e.vlan}` : ''}</td><td></td></tr>`);
  d.routes.forEach((r, i) => rows.push(`<tr><td>${inp(`routes${SEP}${i}${SEP}net`, r.net, '', ipCls(r.net, false))}${inp(`routes${SEP}${i}${SEP}mask`, r.mask, '', maskCls(r.mask))}</td><td>${maskPrefix(r.mask) === 0 ? 'padrão' : 'estática'}</td><td>${inp(`routes${SEP}${i}${SEP}via`, r.via, 'via', ipCls(r.via, false))}</td><td><button class="btn small" data-pact="delRoute" data-i="${i}">✕</button></td></tr>`));
  h += `<div class="box"><h4>Tabela de rotas <small>para onde mandar cada rede</small></h4><table class="grid"><tr><th>Rede</th><th>Tipo</th><th>Saída / via</th><th></th></tr>${rows.join('')}</table><p><button class="btn small" data-pact="addRoute">+ Rota estática</button> <button class="btn small" data-pact="addDefault">+ Rota padrão (0.0.0.0/0)</button></p></div>`;
  h += `<div class="box"><h4>📦 DHCP <small>IP automático para as redes do roteador</small></h4>${poolsHtml('dhcp', d.dhcp)}</div>`;
  h += `<div class="box"><h4>🌍 NAT <small>troca o IP privado pelo público na saída</small></h4><label class="switchrow"><input type="checkbox" data-bool="nat${SEP}on" ${d.nat.on ? 'checked' : ''}> NAT ligado</label>${field('Porta de saída (internet)', `<select data-bind="nat${SEP}outside"><option value="">—</option>${Object.keys(d.ifaces).map((p) => `<option ${d.nat.outside === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`)}</div>`;
  return h;
}

function internetPanel() {
  return `<div class="info"><p>Este é o provedor de internet. Configure o seu roteador assim:</p><p>IP da porta ligada aqui: <code>${ISP.yours}</code><br>Máscara: <code>${ISP.mask}</code><br>Gateway do provedor: <code>${ISP.ip}</code></p><p>Destinos que existem nessa internet:</p><ul>${Object.entries(PUBLIC).map(([ip, v]) => `<li><code>${v.name}</code> — ${ip}${v.dns ? ' (DNS público)' : ''}</li>`).join('')}</ul></div>`;
}

function setPath(obj, path, value) {
  const k = path.split(SEP);
  let o = obj;
  for (let i = 0; i < k.length - 1; i++) o = o[k[i]];
  o[k[k.length - 1]] = value;
}

function bindPanel() {
  const p = $('#panel');
  p.addEventListener('change', (e) => {
    const el = e.target;
    const d = S.sel?.kind === 'dev' ? dev(T, S.sel.id) : null;
    if (el.dataset.linkport) {
      const l = T.links.find((x) => x.id === S.sel.id);
      l[el.dataset.linkport].port = el.value;
      return changed();
    }
    if (!d) return;
    if (el.dataset.bind) {
      let v = el.value.trim();
      if (el.dataset.num !== undefined || /subs§\d+§vlan$/.test(el.dataset.bind)) v = Number(v) || 1;
      if (el.dataset.bind === 'name') v = v || d.name;
      setPath(d, el.dataset.bind, v);
    } else if (el.dataset.bool) setPath(d, el.dataset.bool, el.checked);
    else if (el.dataset.files !== undefined) d.services.files.shares[+el.dataset.files].files = el.value.split(',').map((x) => x.trim()).filter(Boolean);
    else return;
    if (el.dataset.bind?.startsWith('ports') && el.value === 'trunk') toast('Porta em trunk: ela leva todas as VLANs com etiqueta. Use para ligar em outro switch ou num roteador com subinterfaces.');
    changed();
  });
  p.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pact]');
    if (!b) return;
    const a = b.dataset.pact, i = Number(b.dataset.i);
    if (a === 'del' || a === 'delDev') return deleteSel();
    const d = dev(T, S.sel.id);
    if (a === 'mode') { d.ipMode = b.dataset.v; if (d.ipMode === 'static') d.lease = null; }
    if (a === 'renew') { const r = renew(T, d.id); toast(r.msg, 5000); }
    if (a === 'term') return openTerm(d.id);
    if (a === 'addRec') d.services.dns.records.push({ name: '', ip: '' });
    if (a === 'delRec') d.services.dns.records.splice(i, 1);
    if (a === 'addShare') d.services.files.shares.push({ name: 'nova', files: [] });
    if (a === 'addPool' || a === 'delPool') {
      const list = b.dataset.base.split(SEP).reduce((o, k) => o[k], d);
      if (a === 'addPool') list.push({ net: '', mask: '255.255.255.0', start: '', end: '', gw: '', dns: '' }); else list.splice(i, 1);
    }
    if (a === 'addVlan') {
      const id = Number($('#newVlanId').value), name = $('#newVlanName').value.trim() || `VLAN${id}`;
      if (!(id >= 2 && id <= 4094)) return toast('Use um ID de VLAN entre 2 e 4094.');
      if (d.vlans.some((v) => Number(v.id) === id)) return toast('Essa VLAN já existe.');
      d.vlans.push({ id, name });
      d.vlans.sort((x, y) => x.id - y.id);
    }
    if (a === 'delVlan') {
      const id = Number(d.vlans[i].id);
      d.vlans.splice(i, 1);
      for (const pt of Object.values(d.ports)) if (Number(pt.vlan) === id) pt.vlan = 1;
    }
    if (a === 'addSub') d.ifaces[b.dataset.port].subs.push({ vlan: 10 + 10 * d.ifaces[b.dataset.port].subs.length, ip: '', mask: '255.255.255.0' });
    if (a === 'delSub') d.ifaces[b.dataset.port].subs.splice(i, 1);
    if (a === 'addRoute') d.routes.push({ net: '', mask: '255.255.255.0', via: '' });
    if (a === 'addDefault') d.routes.push({ net: '0.0.0.0', mask: '0.0.0.0', via: '' });
    if (a === 'delRoute') d.routes.splice(i, 1);
    changed();
  });
}

// ------------------------------------------------------------------ paleta
const PREFIX = { pc: 'PC', notebook: 'NB', server: 'SRV', printer: 'IMP', switch: 'SW', router: 'R', internet: 'INTERNET' };
function addDevice(type) {
  if (type === 'internet' && T.devices.some((d) => d.type === 'internet')) return toast('Já existe uma Internet na rede.');
  let name = PREFIX[type];
  if (type !== 'internet') { let n = 1; while (T.devices.some((d) => d.name.toLowerCase() === `${PREFIX[type]}-${n}`.toLowerCase())) n++; name = `${PREFIX[type]}-${n}`; }
  // procura um lugar livre perto do centro
  let x = 600, y = 300;
  for (let k = 0; k < 60; k++) {
    const cx = 600 + ((k % 8) - 4) * 120 + 60, cy = 140 + Math.floor(k / 8) * 130;
    if (!T.devices.some((d) => Math.hypot(d.x - cx, d.y - cy) < 100)) { x = cx; y = cy; break; }
  }
  const d = createDevice(type, name, x, y);
  T.devices.push(d);
  S.sel = { kind: 'dev', id: d.id };
  changed();
}

// ------------------------------------------------------------------ terminal
function openTerm(id) {
  const d = dev(T, id);
  S.term = { id, history: S.term?.id === id ? S.term.history : [], hi: -1 };
  $('#term').hidden = false;
  $('#termTitle').textContent = `Prompt de Comando — ${d.name}`;
  $('#termPrompt').textContent = `C:\\Users\\${d.name}>`;
  $('#termOut').textContent = `Rede na Mão [${d.name}]\nDigite "ajuda" para ver os comandos.\n\n`;
  $('#termIn').value = '';
  $('#termIn').focus();
}
function closeTerm() { $('#term').hidden = true; S.term = null; }

function bindTerm() {
  const input = $('#termIn'), out = $('#termOut');
  input.addEventListener('keydown', (e) => {
    if (!S.term) return;
    const h = S.term.history;
    if (e.key === 'ArrowUp') { e.preventDefault(); if (h.length) { S.term.hi = Math.max(0, (S.term.hi < 0 ? h.length : S.term.hi) - 1); input.value = h[S.term.hi]; } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (S.term.hi >= 0) { S.term.hi = Math.min(h.length, S.term.hi + 1); input.value = h[S.term.hi] ?? ''; } return; }
    if (e.key !== 'Enter') return;
    const line = input.value;
    input.value = '';
    if (line.trim()) { h.push(line); S.term.hi = -1; }
    const d = dev(T, S.term.id);
    if (!d) return closeTerm();
    if (/^\s*cls\s*$/i.test(line)) { out.textContent = ''; return; }
    const res = run(T, d.id, line);
    out.textContent += `${$('#termPrompt').textContent}${line}\n${res}\n\n`;
    out.scrollTop = out.scrollHeight;
    changed({ panel: false });
    const m = line.trim().match(/^ping\s+(\S+)/i);
    if (m && parseIp(m[1]) !== null) animate(d.id, ping(T, d.id, m[1]));
  });
  // arrastar a janela pelo título
  const term = $('#term'), bar = term.querySelector('header');
  let off = null;
  bar.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; const r = term.getBoundingClientRect(); off = [e.clientX - r.left, e.clientY - r.top]; bar.setPointerCapture(e.pointerId); });
  bar.addEventListener('pointermove', (e) => { if (!off) return; Object.assign(term.style, { left: `${e.clientX - off[0]}px`, top: `${e.clientY - off[1]}px`, right: 'auto', bottom: 'auto' }); });
  bar.addEventListener('pointerup', () => { off = null; });
}

// ------------------------------------------------------------------ missões
function renderMission() {
  const box = $('#mission');
  const m = mission();
  const count = () => { $('#doneCount').textContent = `${Object.keys(S.done).length}/${MISSIONS.length}`; };
  count();
  if (!m) {
    box.innerHTML = `<span class="lvl">Modo livre</span><h2>🧪 Laboratório</h2><p class="story">Monte a rede que quiser. Ideias: duas VLANs com roteador, DHCP no servidor, internet com NAT, três roteadores com rotas estáticas.</p><div class="row"><button class="btn small" data-act="missions">Ver missões</button><button class="btn small danger" data-mact="clear">Limpar tudo</button></div>`;
    return;
  }
  const prog = progress(m, T);
  const all = prog.every(Boolean);
  const newly = all && !S.done[m.id];
  if (all) { S.done[m.id] = true; count(); }
  const idx = MISSIONS.indexOf(m), next = MISSIONS[idx + 1];
  const shown = S.hints[m.id] ?? 0;
  box.innerHTML = `<span class="lvl">Missão ${idx + 1} de ${MISSIONS.length} · ${esc(m.level)}</span><h2>${esc(m.title)}</h2><p class="story">${esc(m.story)}</p>
    <ul class="goals">${m.goals.map((g, i) => `<li class="${prog[i] ? 'done' : ''}"><span>${prog[i] ? '✅' : '⬜'}</span><span>${esc(g.text)}</span></li>`).join('')}</ul>
    ${all ? `<div class="win">🎉 Missão cumprida!${next ? '' : ' Você completou todas as missões. Agora é com você no modo livre.'}</div>` : ''}
    <div class="row">${all && next ? `<button class="btn small primary" data-mact="next">Próxima missão →</button>` : ''}${!all && shown < m.hints.length ? `<button class="btn small" data-mact="hint">💡 Dica (${shown}/${m.hints.length})</button>` : ''}<button class="btn small" data-mact="reset">↺ Recomeçar</button></div>
    ${m.hints.slice(0, shown).map((h) => `<div class="hint">💡 ${esc(h)}</div>`).join('')}
    <details ${all ? 'open' : ''}><summary>O que você aprende aqui</summary><p>${esc(m.teach)}</p></details>`;
  if (newly) { toast(`🎉 Missão "${m.title}" cumprida!`, 4000); save(); }
}

function bindMission() {
  $('#mission').addEventListener('click', (e) => {
    const a = e.target.closest('[data-mact]')?.dataset.mact;
    if (!a) return;
    const m = mission();
    if (a === 'hint') { S.hints[m.id] = (S.hints[m.id] ?? 0) + 1; renderMission(); save(); }
    if (a === 'reset' && confirm('Recomeçar a missão do jeito inicial?')) { T = m.build(); S.sel = null; closeTerm(); refreshLeases(T); renderAll(); save(); }
    if (a === 'next') openMission(MISSIONS[MISSIONS.indexOf(m) + 1].id);
    if (a === 'clear' && confirm('Apagar todos os equipamentos do modo livre?')) { T = emptyTopo(); S.sel = null; closeTerm(); changed(); }
  });
}

function renderMissionList() {
  $('#missionList').innerHTML = MISSIONS.map((m, i) => `<button class="mcard ${S.done[m.id] ? 'done' : ''}" data-open="${m.id}"><span class="lvl">${i + 1}. ${esc(m.level)}</span><b>${esc(m.title)}</b><small>${esc(m.story.slice(0, 120))}${m.story.length > 120 ? '…' : ''}</small></button>`).join('');
}

// ------------------------------------------------------------------ exportar / importar
function exportJson() {
  const blob = new Blob([JSON.stringify({ app: 'rede-na-mao', version: 1, topo: T }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rede-${S.current}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importJson(file) {
  try {
    const data = JSON.parse(await file.text());
    const t = data.topo ?? data;
    if (!Array.isArray(t.devices) || !Array.isArray(t.links)) throw new Error('formato');
    for (const d of t.devices) if (!TYPES[d.type]) throw new Error('tipo');
    S.saves[S.current] = T;
    S.current = 'free';
    T = t;
    S.sel = null;
    refreshLeases(T);
    renderAll();
    save();
    toast('Rede importada no modo livre.');
  } catch { toast('Arquivo inválido: use um .json exportado pela Rede na Mão.'); }
}

// ------------------------------------------------------------------ utilidades e início
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function renderAll() { renderCanvas(); renderProblems(); renderMission(); renderPanel(); }

function bindGlobal() {
  $('#palette').innerHTML = Object.keys(TYPES).map((k) => `<button class="pal" data-add="${k}" title="Adicionar ${esc(TYPES[k].label)}">${icon(k, 34)}${esc(TYPES[k].label)}</button>`).join('');
  $('#palette').addEventListener('click', (e) => { const b = e.target.closest('[data-add]'); if (b) addDevice(b.dataset.add); });
  document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'missions') { renderMissionList(); $('#missionsDlg').showModal(); }
    if (a === 'free') openMission('free');
    if (a === 'export') exportJson();
    if (a === 'import') $('#importFile').click();
    if (a === 'help') $('#helpDlg').showModal();
    if (a === 'closeTerm') closeTerm();
  });
  $('#importFile').addEventListener('change', (e) => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });
  for (const dlg of document.querySelectorAll('dialog')) dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
  $('#missionList').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) { $('#missionsDlg').close(); openMission(b.dataset.open); } });
}

load();
bindGlobal();
bindCanvas();
bindPanel();
bindTerm();
bindMission();
refreshLeases(T);
renderAll();
if (!localStorage.getItem(STORE)) setTimeout(() => toast('Bem-vindo! Comece pela missão 1 à esquerda. Dúvidas? ❔ Como usar.', 4500), 400);
export { clone };
