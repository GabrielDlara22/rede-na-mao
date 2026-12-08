import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIp, ipStr, maskPrefix, inNet, hostUsable, isPrivate, cidr } from '../src/core/ip.js';
import { emptyTopo, createDevice, connect, ping, forward, renew, refreshLeases, resolve, problems, domains, byName } from '../src/core/net.js';
import { run } from '../src/core/terminal.js';

test('endereços IP e máscaras', () => {
  assert.equal(parseIp('192.168.0.1'), 3232235521);
  assert.equal(ipStr(3232235521), '192.168.0.1');
  for (const bad of ['256.1.1.1', '1.2.3', 'a.b.c.d', '1.2.3.4.5', '']) assert.equal(parseIp(bad), null, bad);
  assert.equal(maskPrefix('255.255.255.0'), 24);
  assert.equal(maskPrefix('255.255.255.252'), 30);
  assert.equal(maskPrefix('0.0.0.0'), 0);
  assert.equal(maskPrefix('255.0.255.0'), null);
  assert.ok(inNet('192.168.1.77', '192.168.1.0', '255.255.255.0'));
  assert.ok(!inNet('192.168.2.1', '192.168.1.0', '255.255.255.0'));
  assert.ok(!hostUsable('192.168.1.0', '255.255.255.0'));
  assert.ok(!hostUsable('192.168.1.255', '255.255.255.0'));
  assert.ok(isPrivate('10.1.2.3') && isPrivate('172.20.0.1') && !isPrivate('200.200.200.2'));
  assert.equal(cidr('10.0.0.6', '255.255.255.252'), '10.0.0.4/30');
});

function lan() {
  const t = emptyTopo();
  const add = (type, name, props = {}) => { const d = Object.assign(createDevice(type, name), props); t.devices.push(d); return d; };
  const sw = add('switch', 'SW');
  const a = add('pc', 'A', { ip: '192.168.0.10' }), b = add('pc', 'B', { ip: '192.168.0.20' });
  connect(t, a.id, sw.id); connect(t, b.id, sw.id);
  return { t, add, sw, a, b };
}

test('mesma rede no mesmo switch: ping vai e volta', () => {
  const { t, a } = lan();
  assert.ok(ping(t, a.id, '192.168.0.20').ok);
  assert.ok(!ping(t, a.id, '192.168.0.99').ok);
});

test('VLANs diferentes não se enxergam; trunk entre switches carrega a VLAN', () => {
  const { t, add, sw, a, b } = lan();
  sw.ports.p2.vlan = 20;
  assert.ok(!ping(t, a.id, '192.168.0.20').ok);
  sw.ports.p1.vlan = 20;
  assert.ok(ping(t, a.id, '192.168.0.20').ok);
  // B vai para outro switch, ligado por trunk
  const sw2 = add('switch', 'SW2');
  t.links = t.links.filter((l) => l.a.dev !== b.id && l.b.dev !== b.id);
  connect(t, b.id, sw2.id); sw2.ports.p1.vlan = 20;
  connect(t, sw.id, sw2.id, 'p8', 'p8');
  assert.ok(!ping(t, a.id, '192.168.0.20').ok, 'portas access na VLAN 1 não passam a VLAN 20');
  sw.ports.p8.mode = 'trunk'; sw2.ports.p8.mode = 'trunk';
  assert.ok(ping(t, a.id, '192.168.0.20').ok);
});

test('sem gateway a resposta não volta, e a mensagem explica', () => {
  const t = emptyTopo();
  const add = (type, name, props = {}) => { const d = Object.assign(createDevice(type, name), props); t.devices.push(d); return d; };
  const r = add('router', 'R');
  r.ifaces['g0/0'].ip = '10.1.0.1'; r.ifaces['g0/1'].ip = '10.2.0.1';
  const a = add('pc', 'A', { ip: '10.1.0.10', gw: '10.1.0.1' }), b = add('pc', 'B', { ip: '10.2.0.10' });
  connect(t, a.id, r.id, 'eth0', 'g0/0'); connect(t, b.id, r.id, 'eth0', 'g0/1');
  const p = ping(t, a.id, '10.2.0.10');
  assert.ok(!p.ok);
  assert.equal(p.stage, 'volta');
  assert.match(p.reason, /gateway/);
  b.gw = '10.2.0.1';
  const ok = ping(t, a.id, '10.2.0.10');
  assert.ok(ok.ok);
  assert.equal(ok.hops.length, 2, 'passa pelo roteador e chega no B');
  assert.match(run(t, a.id, 'tracert 10.2.0.10'), /Rastreamento concluído/);
});

test('DHCP: sem servidor dá 169.254; com escopo entrega IP, gateway e DNS sem repetir', () => {
  const { t, add, sw } = lan();
  const n1 = add('notebook', 'N1', { ipMode: 'dhcp' }), n2 = add('notebook', 'N2', { ipMode: 'dhcp' });
  connect(t, n1.id, sw.id); connect(t, n2.id, sw.id);
  assert.ok(!renew(t, n1.id).ok);
  assert.match(n1.lease.ip, /^169\.254\./);
  const r = add('router', 'R'); r.ifaces['g0/0'].ip = '192.168.0.1';
  r.dhcp.push({ net: '192.168.0.0', mask: '255.255.255.0', start: '192.168.0.10', end: '192.168.0.12', gw: '192.168.0.1', dns: '8.8.8.8' });
  connect(t, r.id, sw.id, 'g0/0');
  refreshLeases(t);
  assert.equal(n1.lease.ip, '192.168.0.11', 'pula o .10, que já é de um PC');
  assert.equal(n2.lease.ip, '192.168.0.12');
  assert.equal(n1.lease.gw, '192.168.0.1');
  assert.match(run(t, n1.id, 'ipconfig /all'), /Servidor DHCP.*R/);
});

test('internet: sem NAT o provedor descarta; com NAT e DNS público funciona', () => {
  const t = emptyTopo();
  const add = (type, name, props = {}) => { const d = Object.assign(createDevice(type, name), props); t.devices.push(d); return d; };
  const i = add('internet', 'NET'), r = add('router', 'R');
  const a = add('pc', 'A', { ip: '192.168.0.10', gw: '192.168.0.1', dns: '8.8.8.8' });
  r.ifaces['g0/0'].ip = '192.168.0.1'; Object.assign(r.ifaces['g0/2'], { ip: '200.200.200.2', mask: '255.255.255.252' });
  r.routes.push({ net: '0.0.0.0', mask: '0.0.0.0', via: '200.200.200.1' });
  connect(t, a.id, r.id, 'eth0', 'g0/0'); connect(t, r.id, i.id, 'g0/2');
  const p = ping(t, a.id, '8.8.8.8');
  assert.ok(!p.ok); assert.match(p.reason, /NAT/);
  r.nat = { on: true, outside: 'g0/2' };
  assert.ok(ping(t, a.id, '8.8.8.8').ok);
  assert.equal(resolve(t, a.id, 'www.exemplo.com.br').ip, '203.0.113.10');
  assert.match(run(t, a.id, 'navegar www.exemplo.com.br'), /Página aberta/);
  assert.match(run(t, a.id, 'ping www.naoexiste.com'), /não pôde encontrar/);
});

test('avisos: IP duplicado, gateway fora da rede e endereço de rede', () => {
  const { t, a, b } = lan();
  b.ip = '192.168.0.10';
  a.gw = '10.0.0.1';
  const p = problems(t).map((x) => x.text).join('\n');
  assert.match(p, /duplicado/);
  assert.match(p, /fora da rede/);
  b.ip = '192.168.0.0';
  assert.match(problems(t).map((x) => x.text).join('\n'), /endereço de rede/);
});

test('loop de roteamento termina com aviso', () => {
  const t = emptyTopo();
  const add = (type, name) => { const d = createDevice(type, name); t.devices.push(d); return d; };
  const r1 = add('router', 'R1'), r2 = add('router', 'R2');
  Object.assign(r1.ifaces['g0/0'], { ip: '10.0.0.1', mask: '255.255.255.252' }); Object.assign(r2.ifaces['g0/0'], { ip: '10.0.0.2', mask: '255.255.255.252' });
  connect(t, r1.id, r2.id, 'g0/0', 'g0/0');
  r1.routes.push({ net: '0.0.0.0', mask: '0.0.0.0', via: '10.0.0.2' }); r2.routes.push({ net: '0.0.0.0', mask: '0.0.0.0', via: '10.0.0.1' });
  const f = forward(t, r1.id, '172.16.0.1');
  assert.ok(!f.ok); assert.match(f.reason, /loop/);
});

test('terminal: comando desconhecido, ajuda e cabo desconectado', () => {
  const { t, add } = lan();
  const c = add('pc', 'C', { ip: '192.168.0.30' });
  assert.match(run(t, c.id, 'xyz'), /não é reconhecido/);
  assert.match(run(t, c.id, 'ajuda'), /ipconfig/);
  assert.match(run(t, c.id, 'ipconfig'), /mídia desconectada/);
  assert.match(run(t, c.id, 'ping 192.168.0.10'), /cabo/);
});
