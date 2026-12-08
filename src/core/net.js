// Motor da Rede na Mão: topologia, VLANs, DHCP, DNS, roteamento, NAT, ping, tracert e serviços.
// Tudo é calculado a partir do estado da topologia (sem pacotes de verdade), com mensagens que explicam o porquê.
import { parseIp, ipStr, maskPrefix, network, inNet, hostUsable, isPrivate, cidr } from './ip.js';

// ------------------------------------------------------------------ tipos de equipamento
export const TYPES = {
  pc: { label: 'PC', host: true, ports: ['eth0'] },
  notebook: { label: 'Notebook', host: true, ports: ['eth0'] },
  server: { label: 'Servidor', host: true, ports: ['eth0'] },
  printer: { label: 'Impressora', host: true, ports: ['eth0'] },
  switch: { label: 'Switch', ports: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'] },
  router: { label: 'Roteador', ports: ['g0/0', 'g0/1', 'g0/2'] },
  internet: { label: 'Internet', ports: ['wan'] },
};

// A "internet" do simulador: o provedor fica em 200.200.200.1/30 e entrega estes destinos.
export const ISP = { ip: '200.200.200.1', mask: '255.255.255.252', yours: '200.200.200.2' };
export const PUBLIC = {
  '8.8.8.8': { name: 'dns.publico.net', dns: true },
  '203.0.113.10': { name: 'www.exemplo.com.br', web: 'Exemplo — site de teste' },
  '203.0.113.20': { name: 'www.noticias.com.br', web: 'Notícias do Dia' },
  '203.0.113.30': { name: 'www.videos.com.br', web: 'Vídeos' },
};
export const PUBLIC_NAMES = Object.fromEntries(Object.entries(PUBLIC).map(([ip, v]) => [v.name, ip]));

let uid = 0;
const newId = (p) => `${p}${Date.now().toString(36)}${(uid++).toString(36)}`;

export function createDevice(type, name, x = 0, y = 0) {
  const d = { id: newId(type.slice(0, 2)), type, name, x, y };
  if (TYPES[type].host) Object.assign(d, { ipMode: type === 'printer' || type === 'server' ? 'static' : 'static', ip: '', mask: '255.255.255.0', gw: '', dns: '', lease: null });
  if (type === 'server') d.services = { dns: { on: false, records: [], forwarder: '' }, dhcp: { on: false, pools: [] }, web: { on: false, title: 'Intranet' }, files: { on: false, shares: [{ name: 'publico', files: ['leia-me.txt'] }] } };
  if (type === 'switch') { d.ports = Object.fromEntries(TYPES.switch.ports.map((p) => [p, { mode: 'access', vlan: 1 }])); d.vlans = [{ id: 1, name: 'default' }]; }
  if (type === 'router') { d.ifaces = Object.fromEntries(TYPES.router.ports.map((p) => [p, { ip: '', mask: '255.255.255.0', subs: [] }])); d.routes = []; d.dhcp = []; d.nat = { on: false, outside: '' }; }
  return d;
}

export const emptyTopo = () => ({ devices: [], links: [] });
export const dev = (t, id) => t.devices.find((d) => d.id === id);
export const byName = (t, name) => t.devices.find((d) => d.name.toLowerCase() === String(name).toLowerCase());
export const linkAt = (t, id, port) => t.links.find((l) => (l.a.dev === id && l.a.port === port) || (l.b.dev === id && l.b.port === port));
export const freePort = (t, d) => TYPES[d.type].ports.find((p) => !linkAt(t, d.id, p)) ?? null;
const other = (l, id, port) => (l.a.dev === id && l.a.port === port ? l.b : l.a);

/** Liga dois equipamentos com um cabo (usa a primeira porta livre de cada lado, ou as portas pedidas). */
export function connect(t, aId, bId, aPort, bPort) {
  const A = dev(t, aId), B = dev(t, bId);
  if (!A || !B) return { error: 'Equipamento não encontrado.' };
  if (A === B) return { error: 'Não dá para ligar um equipamento nele mesmo.' };
  const pa = aPort ?? freePort(t, A), pb = bPort ?? freePort(t, B);
  if (!pa) return { error: `${A.name} não tem porta livre.` };
  if (!pb) return { error: `${B.name} não tem porta livre.` };
  if (linkAt(t, A.id, pa) || linkAt(t, B.id, pb)) return { error: 'Essa porta já está em uso.' };
  const l = { id: newId('ln'), a: { dev: A.id, port: pa }, b: { dev: B.id, port: pb } };
  t.links.push(l);
  return { link: l };
}

export function removeDevice(t, id) {
  t.devices = t.devices.filter((d) => d.id !== id);
  t.links = t.links.filter((l) => l.a.dev !== id && l.b.dev !== id);
}

// ------------------------------------------------------------------ configuração efetiva dos computadores
/** IP que o computador está usando agora (fixo ou recebido por DHCP). */
export function hostConf(d) {
  if (!TYPES[d.type]?.host) return null;
  if (d.ipMode === 'dhcp') return d.lease ? { ...d.lease, dhcp: true } : null;
  if (!parseIp(d.ip) || maskPrefix(d.mask) === null) return null;
  return { ip: d.ip.trim(), mask: d.mask.trim(), gw: (d.gw ?? '').trim(), dns: (d.dns ?? '').trim(), dhcp: false };
}

/** Todas as "pontas" com IP da rede: placas dos computadores, interfaces e subinterfaces dos roteadores, a internet. */
export function endpoints(t) {
  const out = [];
  for (const d of t.devices) {
    if (TYPES[d.type].host) {
      const c = hostConf(d);
      if (c) out.push({ key: `${d.id}|eth0`, dev: d.id, port: 'eth0', ip: c.ip, mask: c.mask, kind: 'host' });
    } else if (d.type === 'router') {
      for (const [p, f] of Object.entries(d.ifaces)) {
        if (parseIp(f.ip) && maskPrefix(f.mask) !== null) out.push({ key: `${d.id}|${p}`, dev: d.id, port: p, ip: f.ip, mask: f.mask, kind: 'router' });
        for (const s of f.subs ?? []) if (parseIp(s.ip) && maskPrefix(s.mask) !== null) out.push({ key: `${d.id}|${p}.${s.vlan}`, dev: d.id, port: p, vlan: s.vlan, ip: s.ip, mask: s.mask, kind: 'router' });
      }
    } else if (d.type === 'internet') {
      out.push({ key: `${d.id}|wan`, dev: d.id, port: 'wan', ip: ISP.ip, mask: ISP.mask, kind: 'internet' });
    }
  }
  return out;
}

// ------------------------------------------------------------------ camada 2: quem enxerga quem (VLANs)
function knownVlans(sw) {
  const s = new Set([1, ...(sw.vlans ?? []).map((v) => Number(v.id))]);
  for (const p of Object.values(sw.ports)) if (p.mode === 'access') s.add(Number(p.vlan));
  return s;
}

/** Calcula o "domínio de broadcast" de cada ponta: duas pontas no mesmo domínio se enxergam diretamente. */
export function domains(t) {
  const parent = new Map();
  const find = (k) => { if (!parent.has(k)) parent.set(k, k); let r = k; while (parent.get(r) !== r) r = parent.get(r); parent.set(k, r); return r; };
  const union = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };

  // o que sai de uma porta: sem etiqueta (untagged) e com etiqueta de VLAN (tagged)
  const side = (end) => {
    const d = dev(t, end.dev);
    if (d.type === 'switch') {
      const p = d.ports[end.port];
      if (p.mode === 'trunk') return { sw: d, trunk: true, untagged: `sw|${d.id}|1` };
      return { sw: d, trunk: false, untagged: `sw|${d.id}|${Number(p.vlan)}` };
    }
    const tagged = {};
    if (d.type === 'router') for (const s of d.ifaces[end.port].subs ?? []) tagged[Number(s.vlan)] = `${d.id}|${end.port}.${s.vlan}`;
    return { untagged: `${d.id}|${end.port}`, tagged };
  };

  for (const l of t.links) {
    const A = side(l.a), B = side(l.b);
    union(A.untagged, B.untagged);
    if (A.sw && B.sw) {
      if (A.trunk && B.trunk) { const vb = knownVlans(B.sw); for (const v of knownVlans(A.sw)) if (vb.has(v)) union(`sw|${A.sw.id}|${v}`, `sw|${B.sw.id}|${v}`); }
    } else if (A.sw || B.sw) {
      const [S, X] = A.sw ? [A, B] : [B, A];
      if (S.trunk) for (const [v, k] of Object.entries(X.tagged)) union(k, `sw|${S.sw.id}|${v}`); // subinterfaces só passam em porta trunk
    } else {
      for (const [v, k] of Object.entries(A.tagged)) if (B.tagged[v]) union(k, B.tagged[v]);
    }
  }
  return (key) => find(key);
}

// ------------------------------------------------------------------ DHCP
function dhcpSources(t, dom, hostKey) {
  const mine = dom(hostKey);
  const out = [];
  for (const e of endpoints(t)) {
    if (dom(e.key) !== mine || e.key === hostKey) continue;
    const d = dev(t, e.dev);
    const pools = d.type === 'router' ? d.dhcp : d.type === 'server' && d.services.dhcp.on ? d.services.dhcp.pools : [];
    for (const p of pools ?? []) if (inNet(e.ip, p.net, p.mask)) out.push({ server: d, pool: p, ep: e });
  }
  return out;
}

function usedIps(t, dom, domainId, except) {
  const s = new Set();
  for (const e of endpoints(t)) if (dom(e.key) === domainId && e.dev !== except) s.add(e.ip);
  return s;
}

/** Pede (ou renova) um IP por DHCP. Devolve { ok, lease, msg }. */
export function renew(t, id, dom = domains(t)) {
  const d = dev(t, id);
  const key = `${d.id}|eth0`;
  if (!linkAt(t, d.id, 'eth0')) { d.lease = null; return { ok: false, msg: 'O cabo de rede está desconectado.' }; }
  const src = dhcpSources(t, dom, key);
  if (!src.length) {
    d.lease = apipa(d);
    return { ok: false, msg: 'Nenhum servidor DHCP respondeu nesta rede. O Windows se deu um IP automático 169.254.x.x, que só fala com quem está na mesma situação.' };
  }
  const { server, pool } = src[0];
  const used = usedIps(t, dom, dom(key), d.id);
  const start = parseIp(pool.start), end = parseIp(pool.end);
  const keep = d.lease && !d.lease.apipa && inNet(d.lease.ip, pool.net, pool.mask) && !used.has(d.lease.ip) && parseIp(d.lease.ip) >= start && parseIp(d.lease.ip) <= end;
  let ip = keep ? d.lease.ip : null;
  for (let n = start; !ip && n !== null && end !== null && n <= end; n++) if (!used.has(ipStr(n))) ip = ipStr(n);
  if (!ip) { d.lease = apipa(d); return { ok: false, msg: `O DHCP de ${server.name} está sem endereços livres na faixa ${pool.start}–${pool.end}.` }; }
  d.lease = { ip, mask: pool.mask, gw: pool.gw ?? '', dns: pool.dns ?? '', server: server.name };
  return { ok: true, lease: d.lease, msg: `Recebeu ${ip} de ${server.name}.` };
}

function apipa(d) {
  let h = 0;
  for (const c of d.id) h = (h * 31 + c.charCodeAt(0)) % 65000;
  return { ip: `169.254.${1 + (h % 254)}.${1 + (Math.floor(h / 254) % 254)}`, mask: '255.255.0.0', gw: '', dns: '', apipa: true };
}

export function release(t, id) { const d = dev(t, id); d.lease = null; }

/** Depois de qualquer mudança, os computadores em DHCP pedem/atualizam o IP, como fariam ao ligar o cabo. */
export function refreshLeases(t) {
  for (const d of t.devices) if (TYPES[d.type].host && d.ipMode === 'dhcp') renew(t, d.id, domains(t));
}

// ------------------------------------------------------------------ camada 3: encaminhamento
const MAX_HOPS = 16;

function arp(t, dom, eps, fromKey, ip) {
  const here = dom(fromKey);
  return eps.filter((e) => e.key !== fromKey && e.ip === ip && dom(e.key) === here);
}

/** Melhor rota no roteador para um destino: conectadas + estáticas, maior prefixo vence. */
export function lookup(t, r, dst) {
  const eps = endpoints(t).filter((e) => e.dev === r.id);
  let best = null;
  for (const e of eps) if (inNet(dst, e.ip, e.mask)) { const p = maskPrefix(e.mask); if (!best || p > best.prefix) best = { prefix: p, out: e, via: null, kind: 'conectada' }; }
  for (const rt of r.routes ?? []) {
    const p = maskPrefix(rt.mask);
    if (p === null || parseIp(rt.net) === null || !inNet(dst, rt.net, rt.mask)) continue;
    if (!best || p > best.prefix) {
      const out = eps.find((e) => inNet(rt.via, e.ip, e.mask));
      best = { prefix: p, out, via: rt.via, kind: p === 0 ? 'padrão' : 'estática', route: rt };
    }
  }
  return best;
}

/**
 * Leva um pacote de um equipamento até um IP. Devolve:
 * { ok, at (equipamento onde chegou), hops: [{dev, ip}], reason, src (IP de origem final, já com NAT), nat (roteador) }
 */
export function forward(t, startId, dst, opts = {}) {
  const dom = opts.dom ?? domains(t);
  const eps = opts.eps ?? endpoints(t);
  const start = dev(t, startId);
  const hops = [];
  let src = opts.src, nat = null;
  const fail = (reason, at) => ({ ok: false, reason, hops, at, src, nat });
  if (parseIp(dst) === null) return fail(`"${dst}" não é um endereço IP válido.`);

  // saída do computador
  let cur = start, outEp, nextHop;
  if (TYPES[start.type].host) {
    const c = hostConf(start);
    if (!linkAt(t, start.id, 'eth0')) return fail(`${start.name} está com o cabo de rede desconectado.`);
    if (!c) return fail(start.ipMode === 'dhcp' ? `${start.name} está em DHCP mas ainda não recebeu IP.` : `${start.name} não tem IP configurado.`);
    src = src ?? c.ip;
    if (dst === c.ip) return { ok: true, at: start, hops, src, nat };
    outEp = eps.find((e) => e.key === `${start.id}|eth0`);
    if (inNet(dst, c.ip, c.mask)) nextHop = dst;
    else {
      if (!c.gw) return fail(`${start.name} não tem gateway padrão: ele não sabe para onde mandar pacotes de outra rede (${dst} não está em ${cidr(c.ip, c.mask)}).`);
      if (!inNet(c.gw, c.ip, c.mask)) return fail(`O gateway ${c.gw} de ${start.name} não está na mesma rede que ele (${cidr(c.ip, c.mask)}). Confira o IP e a máscara.`);
      nextHop = c.gw;
    }
  } else if (start.type === 'router') {
    const own = eps.find((e) => e.dev === start.id && e.ip === dst);
    if (own) return { ok: true, at: start, hops, src, nat };
    const r = lookup(t, start, dst);
    if (!r) return fail(`${start.name} não tem rota para ${dst}.`, start);
    if (!r.out) return fail(`${start.name} tem rota para ${dst} via ${r.via}, mas ${r.via} não está em nenhuma rede ligada a ele.`, start);
    outEp = r.out; nextHop = r.via ?? dst;
    src = src ?? outEp.ip;
  } else return fail('Origem inválida.');

  for (let ttl = 0; ttl < MAX_HOPS; ttl++) {
    // NAT na saída para a internet
    if (cur.type === 'router' && cur.nat?.on && cur.nat.outside === outEp.port && isPrivate(src)) { src = outEp.ip; nat = cur; }
    const found = arp(t, dom, eps, outEp.key, nextHop);
    if (!found.length) {
      const who = cur.type === 'router' ? cur.name : TYPES[cur.type].host ? cur.name : cur.name;
      if (nextHop !== dst) return fail(`${who} manda para o ${cur.type === 'router' ? 'próximo salto' : 'gateway'} ${nextHop}, mas ninguém com esse IP responde na rede dele (cabo, VLAN ou IP errado).`, cur);
      return fail(`Ninguém com o IP ${dst} responde na rede de ${who} (o destino está desligado, em outra VLAN ou com IP diferente).`, cur);
    }
    const ep = found[0];
    const d = dev(t, ep.dev);
    if (ep.ip === dst) { if (d.type !== 'internet') hops.push({ dev: d.id, ip: ep.ip }); return { ok: true, at: d, hops, src, nat, conflict: found.length > 1 }; }
    hops.push({ dev: d.id, ip: ep.ip });
    if (d.type === 'internet') {
      if (!PUBLIC[dst]) return fail(`O destino ${dst} não existe na internet do simulador${isPrivate(dst) ? ' (é um IP privado: ele só existe dentro de redes locais)' : ''}.`, d);
      if (isPrivate(src)) return fail(`O pacote chegou na internet com origem ${src}, que é IP privado, e foi descartado pelo provedor. Falta ligar o NAT no roteador.`, d);
      return { ok: true, at: d, public: PUBLIC[dst], hops: [...hops, { dev: d.id, ip: dst }], src, nat };
    }
    if (TYPES[d.type].host) return fail(`${d.name} (${ep.ip}) é um computador, não um roteador: ele não repassa pacotes para outras redes. Confira o gateway.`, d);
    // roteador
    cur = d;
    if (eps.some((e) => e.dev === d.id && e.ip === dst)) return { ok: true, at: d, hops, src, nat };
    const r = lookup(t, d, dst);
    if (!r) return fail(`${d.name} não tem rota para ${dst}. Adicione uma rota estática (ou uma rota padrão).`, d);
    if (!r.out) return fail(`${d.name} tem rota para ${dst} via ${r.via}, mas ${r.via} não está em nenhuma rede ligada a ele.`, d);
    outEp = r.out; nextHop = r.via ?? dst;
  }
  return fail('O pacote ficou dando voltas entre os roteadores até o TTL acabar (loop de roteamento).');
}

/** Ping: ida e volta. Devolve { ok, reason, hops, back, at }. */
export function ping(t, fromId, dst) {
  const dom = domains(t), eps = endpoints(t);
  const go = forward(t, fromId, dst, { dom, eps });
  if (!go.ok) return { ...go, stage: 'ida' };
  const from = dev(t, fromId);
  const origin = TYPES[from.type].host ? hostConf(from).ip : go.src;
  // volta: do destino para a origem (se teve NAT, a internet responde para o roteador, que devolve para a origem)
  let back;
  if (go.at.type === 'internet') {
    // a internet só responde para IP público: com NAT, responde ao roteador, que devolve para a origem
    if (isPrivate(go.src)) return { ok: false, stage: 'volta', hops: go.hops, at: go.at, reason: `O provedor recebeu o pacote com origem ${go.src} (IP privado) e não tem como responder. Falta ligar o NAT no roteador.` };
    back = go.nat ? forward(t, go.nat.id, origin, { dom, eps }) : { ok: true, hops: [], at: from };
  } else back = forward(t, go.at.id, origin, { dom, eps, src: dst });
  if (!back.ok || back.at?.id !== fromId) {
    return { ok: false, stage: 'volta', hops: go.hops, reason: `O pacote chegou em ${go.public ? go.public.name : go.at.name}, mas a resposta não volta: ${back.ok ? 'ela chega em outro equipamento.' : back.reason}`, at: go.at };
  }
  return { ok: true, hops: go.hops, back: back.hops, at: go.at, public: go.public, conflict: go.conflict, nat: go.nat };
}

// ------------------------------------------------------------------ DNS e serviços
const norm = (n) => String(n).trim().toLowerCase().replace(/\.$/, '');

/** Resolve um nome a partir de um computador. Devolve { ok, ip, server, reason }. */
export function resolve(t, fromId, name) {
  const n = norm(name);
  if (parseIp(n)) return { ok: true, ip: n };
  const from = dev(t, fromId);
  const c = TYPES[from.type].host ? hostConf(from) : null;
  if (!c) return { ok: false, reason: `${from.name} não tem IP, então não consegue perguntar ao DNS.` };
  if (!c.dns) return { ok: false, reason: `${from.name} não tem servidor DNS configurado, então não sabe a quem perguntar o IP de "${n}".` };
  const p = ping(t, fromId, c.dns);
  if (!p.ok) return { ok: false, reason: `O servidor DNS ${c.dns} não responde: ${p.reason}` };
  return askDns(t, p.at, c.dns, n, 0);
}

function askDns(t, at, dnsIp, n, depth) {
  if (PUBLIC[dnsIp]?.dns) {
    const ip = PUBLIC_NAMES[n];
    return ip ? { ok: true, ip, server: dnsIp } : { ok: false, reason: `O DNS público não conhece "${n}" (nome inexistente na internet).`, nx: true };
  }
  if (at?.type !== 'server' || !at.services.dns.on) return { ok: false, reason: `${at?.name ?? dnsIp} (${dnsIp}) não é um servidor DNS: o serviço de DNS não está ligado nele.` };
  const rec = at.services.dns.records.find((r) => norm(r.name) === n);
  if (rec) return parseIp(rec.ip) ? { ok: true, ip: rec.ip, server: dnsIp } : { ok: false, reason: `O registro de "${n}" em ${at.name} tem um IP inválido.` };
  const fw = at.services.dns.forwarder?.trim();
  if (fw && depth < 2) {
    const p = ping(t, at.id, fw);
    if (!p.ok) return { ok: false, reason: `${at.name} não conhece "${n}" e tentou perguntar ao encaminhador ${fw}, que não respondeu: ${p.reason}` };
    return askDns(t, p.at, fw, n, depth + 1);
  }
  return { ok: false, reason: `${at.name} não tem registro para "${n}"${fw ? '' : ' e não tem encaminhador (forwarder) para perguntar à internet'}.`, nx: true };
}

/** Abre um site: resolve o nome, chega no servidor e confere se ele tem o serviço web. */
export function browse(t, fromId, url) {
  const host = norm(String(url).replace(/^https?:\/\//i, '').split('/')[0]);
  const r = resolve(t, fromId, host);
  if (!r.ok) return r;
  const p = ping(t, fromId, r.ip);
  if (!p.ok) return { ok: false, reason: `O nome resolveu para ${r.ip}, mas o servidor não responde: ${p.reason}` };
  if (p.public) return p.public.web ? { ok: true, title: p.public.web, ip: r.ip } : { ok: false, reason: `${r.ip} não tem site.` };
  const d = p.at;
  if (d.type === 'server' && d.services.web.on) return { ok: true, title: d.services.web.title || d.name, ip: r.ip };
  return { ok: false, reason: `${d.name} (${r.ip}) respondeu, mas não tem servidor web ligado.` };
}

/** Acessa uma pasta compartilhada: \\servidor\pasta */
export function share(t, fromId, path) {
  const m = String(path).trim().match(/^\\\\([^\\]+)\\([^\\]+)\\?$/);
  if (!m) return { ok: false, reason: 'Use o formato \\\\servidor\\pasta.' };
  const r = resolve(t, fromId, m[1]);
  if (!r.ok) return r;
  const p = ping(t, fromId, r.ip);
  if (!p.ok) return { ok: false, reason: `O caminho não foi encontrado: ${p.reason}` };
  const d = p.at;
  if (d.type !== 'server' || !d.services.files.on) return { ok: false, reason: `${d.name ?? r.ip} não compartilha arquivos (serviço de arquivos desligado).` };
  const s = d.services.files.shares.find((x) => norm(x.name) === norm(m[2]));
  if (!s) return { ok: false, reason: `${d.name} não tem a pasta "${m[2]}". Pastas: ${d.services.files.shares.map((x) => x.name).join(', ') || 'nenhuma'}.` };
  return { ok: true, server: d.name, files: s.files };
}

// ------------------------------------------------------------------ diagnóstico
/** Problemas visíveis na configuração, para o painel de avisos. */
export function problems(t) {
  const out = [];
  const eps = endpoints(t), dom = domains(t);
  const seen = new Map();
  for (const e of eps) {
    const k = `${dom(e.key)}|${e.ip}`;
    if (seen.has(k)) out.push({ level: 'bad', dev: e.dev, text: `IP ${e.ip} duplicado: ${dev(t, seen.get(k)).name} e ${dev(t, e.dev).name} usam o mesmo endereço na mesma rede.` });
    else seen.set(k, e.dev);
  }
  for (const d of t.devices) {
    if (TYPES[d.type].host) {
      if (!linkAt(t, d.id, 'eth0')) { out.push({ level: 'warn', dev: d.id, text: `${d.name} está sem cabo.` }); continue; }
      const c = hostConf(d);
      if (d.ipMode === 'static') {
        if (!d.ip) out.push({ level: 'warn', dev: d.id, text: `${d.name} não tem IP.` });
        else if (!parseIp(d.ip)) out.push({ level: 'bad', dev: d.id, text: `${d.name}: "${d.ip}" não é um IP válido.` });
        else if (maskPrefix(d.mask) === null) out.push({ level: 'bad', dev: d.id, text: `${d.name}: máscara "${d.mask}" inválida.` });
        else if (!hostUsable(d.ip, d.mask)) out.push({ level: 'bad', dev: d.id, text: `${d.name}: ${d.ip} é o endereço de rede ou de broadcast de ${cidr(d.ip, d.mask)} e não pode ser usado por um computador.` });
        if (c && d.gw && !inNet(d.gw, c.ip, c.mask)) out.push({ level: 'bad', dev: d.id, text: `${d.name}: o gateway ${d.gw} está fora da rede ${cidr(c.ip, c.mask)}.` });
      } else if (d.lease?.apipa) out.push({ level: 'warn', dev: d.id, text: `${d.name} pediu IP por DHCP e ninguém respondeu (está com 169.254.x.x).` });
    }
  }
  return out;
}

export function clone(t) { return JSON.parse(JSON.stringify(t)); }
export { cidr, network, ipStr };
