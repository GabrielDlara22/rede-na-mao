// Missões: cada uma monta uma rede (às vezes com defeitos), diz o objetivo e confere sozinha quando dá certo.
// solve() aplica a solução: é usado nos testes para garantir que toda missão tem saída.
import { createDevice, connect, emptyTopo, byName, ping, browse, share, resolve, hostConf, refreshLeases, linkAt, TYPES } from './net.js';
import { inNet } from './ip.js';

// ------------------------------------------------------------------ ajudantes para montar redes
function mk(t, type, name, x, y, props = {}) {
  const d = createDevice(type, name, x, y);
  Object.assign(d, props);
  t.devices.push(d);
  return d;
}
const wire = (t, a, b, pa, pb) => connect(t, a.id, b.id, pa, pb);
const N = (t, n) => byName(t, n);
const can = (t, a, b) => { const A = N(t, a); return !!A && ping(t, A.id, b).ok; };
const canName = (t, a, b) => { const A = N(t, a); return !!A && !!N(t, b) && !!hostConf(N(t, b)) && ping(t, A.id, hostConf(N(t, b)).ip).ok; };
const pc = (t, name, x, y, ip = '', mask = '255.255.255.0', gw = '', more = {}) => mk(t, 'pc', name, x, y, { ip, mask, gw, ...more });
const dhcpPc = (t, name, x, y) => mk(t, 'pc', name, x, y, { ipMode: 'dhcp' });
const setIf = (r, port, ip, mask = '255.255.255.0') => Object.assign(r.ifaces[port], { ip, mask });
const vlanOf = (t, name) => {
  const d = N(t, name); if (!d) return null;
  const l = t.links.find((x) => x.a.dev === d.id || x.b.dev === d.id); if (!l) return null;
  const o = l.a.dev === d.id ? l.b : l.a;
  const s = t.devices.find((x) => x.id === o.dev);
  return s?.type === 'switch' && s.ports[o.port].mode === 'access' ? Number(s.ports[o.port].vlan) : null;
};
const portOf = (t, devName, swName) => {
  const d = N(t, devName), s = N(t, swName);
  const l = t.links.find((x) => (x.a.dev === d.id && x.b.dev === s.id) || (x.b.dev === d.id && x.a.dev === s.id));
  return l.a.dev === s.id ? l.a.port : l.b.port;
};

// ------------------------------------------------------------------ missões
export const MISSIONS = [
  {
    id: 'cabo', title: 'Primeiro cabo', level: 'Básico',
    story: 'Dois computadores novos chegaram no escritório e precisam trocar arquivos. Ligue um no outro e dê um endereço para cada um.',
    teach: 'Todo equipamento numa rede precisa de um endereço IP. Para dois computadores conversarem diretamente, eles precisam estar na mesma rede: com a máscara 255.255.255.0, os três primeiros números do IP têm que ser iguais (ex.: 192.168.0.10 e 192.168.0.20) e o último tem que ser diferente.',
    build() { const t = emptyTopo(); pc(t, 'PC-1', 300, 300); pc(t, 'PC-2', 700, 300); return t; },
    goals: [
      { text: 'Ligue um cabo entre o PC-1 e o PC-2', check: (t) => !!N(t, 'PC-1') && !!linkAt(t, N(t, 'PC-1').id, 'eth0') && !!N(t, 'PC-2') && !!linkAt(t, N(t, 'PC-2').id, 'eth0') },
      { text: 'Dê um IP para cada um, na rede 192.168.0.0/24', check: (t) => ['PC-1', 'PC-2'].every((n) => { const c = N(t, n) && hostConf(N(t, n)); return c && inNet(c.ip, '192.168.0.0', '255.255.255.0'); }) },
      { text: 'O PC-1 consegue pingar o PC-2', check: (t) => canName(t, 'PC-1', 'PC-2') },
    ],
    hints: ['Use o botão 🔌 Cabo e clique no PC-1 e depois no PC-2.', 'Clique no PC-1 e preencha IP 192.168.0.10 e máscara 255.255.255.0. No PC-2, use 192.168.0.20.', 'Dê dois cliques no PC-1 para abrir o terminal e digite: ping 192.168.0.20'],
    solve(t) { wire(t, N(t, 'PC-1'), N(t, 'PC-2')); Object.assign(N(t, 'PC-1'), { ip: '192.168.0.10' }); Object.assign(N(t, 'PC-2'), { ip: '192.168.0.20' }); },
  },
  {
    id: 'mascara', title: 'Máscara trocada', level: 'Básico',
    story: 'Chamado #1042: "O PC-2 não acha o PC-1 de jeito nenhum, mas o cabo está ok." Descubra o que está errado.',
    teach: 'A máscara diz quais números do IP são "a rede" e quais são "a máquina". Se dois computadores acham que estão em redes diferentes, eles nem tentam conversar diretamente: mandam para o gateway. Confira IP e máscara dos dois.',
    build() { const t = emptyTopo(); const s = mk(t, 'switch', 'SW-1', 500, 200); const a = pc(t, 'PC-1', 300, 380, '192.168.0.10'); const b = pc(t, 'PC-2', 700, 380, '192.168.1.20', '255.255.255.0'); wire(t, a, s); wire(t, b, s); return t; },
    goals: [{ text: 'O PC-1 consegue pingar o PC-2 e o PC-2 consegue pingar o PC-1', check: (t) => canName(t, 'PC-1', 'PC-2') && canName(t, 'PC-2', 'PC-1') }],
    hints: ['Abra o terminal do PC-2 e rode ipconfig. Compare com o do PC-1.', 'O PC-2 está na rede 192.168.1.0, o PC-1 na 192.168.0.0. Troque o IP do PC-2 para 192.168.0.20.'],
    solve(t) { N(t, 'PC-2').ip = '192.168.0.20'; },
  },
  {
    id: 'switch', title: 'Escritório com switch', level: 'Básico',
    story: 'O escritório tem 4 PCs e uma impressora (192.168.0.50). Só que metade dos cabos não está ligada e um PC está com IP repetido.',
    teach: 'O switch é o "T" da rede: liga vários equipamentos na mesma rede local. Cada equipamento precisa de um IP diferente; dois com o mesmo IP brigam pelo endereço e a rede fica instável.',
    build() {
      const t = emptyTopo(); const s = mk(t, 'switch', 'SW-1', 500, 160);
      const p = mk(t, 'printer', 'IMPRESSORA', 840, 160, { ip: '192.168.0.50' });
      const a = pc(t, 'PC-1', 200, 400, '192.168.0.11'), b = pc(t, 'PC-2', 400, 400, '192.168.0.12');
      pc(t, 'PC-3', 600, 400, '192.168.0.12'); pc(t, 'PC-4', 800, 400, '192.168.0.14');
      wire(t, a, s); wire(t, b, s); wire(t, p, s); return t;
    },
    goals: [
      { text: 'Todos os PCs ligados ao switch', check: (t) => ['PC-1', 'PC-2', 'PC-3', 'PC-4'].every((n) => N(t, n) && linkAt(t, N(t, n).id, 'eth0')) },
      { text: 'Nenhum IP repetido', check: (t) => { const ips = ['PC-1', 'PC-2', 'PC-3', 'PC-4', 'IMPRESSORA'].map((n) => N(t, n) && hostConf(N(t, n))?.ip).filter(Boolean); return ips.length === 5 && new Set(ips).size === 5; } },
      { text: 'Os 4 PCs conseguem pingar a impressora', check: (t) => ['PC-1', 'PC-2', 'PC-3', 'PC-4'].every((n) => can(t, n, '192.168.0.50')) },
    ],
    hints: ['Ligue o PC-3 e o PC-4 no SW-1 com o botão 🔌 Cabo.', 'O PC-3 está com o mesmo IP do PC-2 (192.168.0.12). Troque para 192.168.0.13.'],
    solve(t) { wire(t, N(t, 'PC-3'), N(t, 'SW-1')); wire(t, N(t, 'PC-4'), N(t, 'SW-1')); N(t, 'PC-3').ip = '192.168.0.13'; },
  },
  {
    id: 'roteador', title: 'Duas redes, um roteador', level: 'Intermediário',
    story: 'A empresa tem o andar de cima (192.168.10.0/24) e o de baixo (192.168.20.0/24). Instalaram um roteador entre os dois, mas ninguém configurou nada.',
    teach: 'Redes diferentes só se falam por um roteador. Cada porta do roteador fica numa rede e ganha um IP dela (normalmente o .1). Esse IP é o gateway padrão dos computadores daquela rede: é para lá que eles mandam tudo o que não é da rede deles.',
    build() {
      const t = emptyTopo(); const r = mk(t, 'router', 'R-1', 500, 120);
      const s1 = mk(t, 'switch', 'SW-CIMA', 250, 280), s2 = mk(t, 'switch', 'SW-BAIXO', 750, 280);
      wire(t, r, s1, 'g0/0'); wire(t, r, s2, 'g0/1');
      wire(t, pc(t, 'PC-A1', 150, 460, '192.168.10.11'), s1); wire(t, pc(t, 'PC-A2', 350, 460, '192.168.10.12'), s1);
      wire(t, pc(t, 'PC-B1', 650, 460, '192.168.20.11'), s2); wire(t, pc(t, 'PC-B2', 850, 460, '192.168.20.12'), s2);
      return t;
    },
    goals: [
      { text: 'O PC-A1 pinga o gateway da sua rede (192.168.10.1)', check: (t) => can(t, 'PC-A1', '192.168.10.1') },
      { text: 'O PC-B1 pinga o gateway da sua rede (192.168.20.1)', check: (t) => can(t, 'PC-B1', '192.168.20.1') },
      { text: 'O PC-A1 pinga o PC-B1', check: (t) => canName(t, 'PC-A1', 'PC-B1') },
      { text: 'O PC-A2 pinga o PC-B2', check: (t) => canName(t, 'PC-A2', 'PC-B2') },
    ],
    hints: ['Clique no R-1. Na porta g0/0 (ligada ao SW-CIMA) coloque 192.168.10.1; na g0/1, 192.168.20.1.', 'Agora cada PC precisa do gateway: 192.168.10.1 para os de cima e 192.168.20.1 para os de baixo.'],
    solve(t) { const r = N(t, 'R-1'); setIf(r, 'g0/0', '192.168.10.1'); setIf(r, 'g0/1', '192.168.20.1'); for (const n of ['PC-A1', 'PC-A2']) N(t, n).gw = '192.168.10.1'; for (const n of ['PC-B1', 'PC-B2']) N(t, n).gw = '192.168.20.1'; },
  },
  {
    id: 'dhcp', title: 'DHCP: IP automático', level: 'Intermediário',
    story: 'Chegaram 4 notebooks novos e ninguém quer configurar IP na mão. Eles estão em "Automático (DHCP)", mas estão pegando 169.254.x.x.',
    teach: 'O DHCP entrega IP, máscara, gateway e DNS automaticamente. Quem pede é o computador; quem responde é um servidor DHCP na mesma rede (aqui, o roteador). Quando ninguém responde, o Windows se dá um IP 169.254.x.x, que não serve para nada além da rede local.',
    build() {
      const t = emptyTopo(); const r = mk(t, 'router', 'R-1', 500, 110); setIf(r, 'g0/0', '192.168.0.1');
      const s = mk(t, 'switch', 'SW-1', 500, 270); wire(t, r, s, 'g0/0');
      ['NB-1', 'NB-2', 'NB-3', 'NB-4'].forEach((n, i) => wire(t, mk(t, 'notebook', n, 200 + i * 200, 450, { ipMode: 'dhcp' }), s));
      refreshLeases(t); return t;
    },
    goals: [
      { text: 'Os 4 notebooks recebem IP entre 192.168.0.100 e 192.168.0.200', check: (t) => ['NB-1', 'NB-2', 'NB-3', 'NB-4'].every((n) => { const c = N(t, n) && hostConf(N(t, n)); return c && !c.apipa && c.ip.startsWith('192.168.0.') && +c.ip.split('.')[3] >= 100 && +c.ip.split('.')[3] <= 200; }) },
      { text: 'Todos recebem o gateway 192.168.0.1 e pingam o roteador', check: (t) => ['NB-1', 'NB-2', 'NB-3', 'NB-4'].every((n) => N(t, n) && hostConf(N(t, n))?.gw === '192.168.0.1' && can(t, n, '192.168.0.1')) },
    ],
    hints: ['Clique no R-1 e crie um escopo DHCP: rede 192.168.0.0, máscara 255.255.255.0, de 192.168.0.100 até 192.168.0.200, gateway 192.168.0.1.', 'Depois, no terminal de um notebook, rode ipconfig /renew (ou espere: eles pedem sozinhos).'],
    solve(t) { N(t, 'R-1').dhcp.push({ net: '192.168.0.0', mask: '255.255.255.0', start: '192.168.0.100', end: '192.168.0.200', gw: '192.168.0.1', dns: '' }); refreshLeases(t); },
  },
  {
    id: 'dns', title: 'Nomes com DNS', level: 'Intermediário',
    story: 'O pessoal decorou o IP da intranet (192.168.0.5), mas vai mudar de servidor. Queremos acessar por nome: intranet.empresa.local.',
    teach: 'O DNS é a agenda de telefones da rede: traduz nomes em IPs. Os computadores precisam saber o IP do servidor DNS (campo DNS), e o servidor precisa ter um registro "nome → IP" para cada nome.',
    build() {
      const t = emptyTopo(); const s = mk(t, 'switch', 'SW-1', 500, 200);
      const srv = mk(t, 'server', 'SRV-01', 500, 50, { ip: '192.168.0.5' }); srv.services.web = { on: true, title: 'Intranet da Empresa' };
      wire(t, srv, s); wire(t, pc(t, 'PC-1', 300, 400, '192.168.0.11'), s); wire(t, pc(t, 'PC-2', 700, 400, '192.168.0.12'), s);
      return t;
    },
    goals: [
      { text: 'Ligue o serviço de DNS no SRV-01', check: (t) => !!N(t, 'SRV-01')?.services.dns.on },
      { text: 'Crie o registro intranet.empresa.local → 192.168.0.5', check: (t) => !!N(t, 'SRV-01')?.services.dns.records.some((r) => r.name.toLowerCase() === 'intranet.empresa.local' && r.ip === '192.168.0.5') },
      { text: 'O PC-1 abre http://intranet.empresa.local', check: (t) => !!N(t, 'PC-1') && browse(t, N(t, 'PC-1').id, 'intranet.empresa.local').ok },
      { text: 'O PC-2 também', check: (t) => !!N(t, 'PC-2') && browse(t, N(t, 'PC-2').id, 'intranet.empresa.local').ok },
    ],
    hints: ['Clique no SRV-01, ligue o DNS e adicione o registro.', 'Em cada PC, preencha o campo DNS com 192.168.0.5. Teste com: nslookup intranet.empresa.local e navegar intranet.empresa.local'],
    solve(t) { const s = N(t, 'SRV-01'); s.services.dns.on = true; s.services.dns.records.push({ name: 'intranet.empresa.local', ip: '192.168.0.5' }); N(t, 'PC-1').dns = '192.168.0.5'; N(t, 'PC-2').dns = '192.168.0.5'; },
  },
  {
    id: 'vlan', title: 'VLANs: Financeiro e RH', level: 'Intermediário',
    story: 'A diretoria pediu: o Financeiro não pode enxergar o RH, e vice-versa. Só que todos estão no mesmo switch e na mesma rede.',
    teach: 'VLAN divide um switch em vários switches "virtuais". Portas em VLANs diferentes não se enxergam, mesmo com IPs da mesma rede. Coloque as portas do Financeiro na VLAN 10 e as do RH na VLAN 20.',
    build() {
      const t = emptyTopo(); const s = mk(t, 'switch', 'SW-1', 500, 180);
      [['FIN-1', 150, '11'], ['FIN-2', 350, '12'], ['RH-1', 650, '21'], ['RH-2', 850, '22']].forEach(([n, x, h]) => wire(t, pc(t, n, x, 420, `192.168.0.${h}`), s));
      return t;
    },
    goals: [
      { text: 'FIN-1 e FIN-2 se pingam', check: (t) => canName(t, 'FIN-1', 'FIN-2') },
      { text: 'RH-1 e RH-2 se pingam', check: (t) => canName(t, 'RH-1', 'RH-2') },
      { text: 'O FIN-1 NÃO consegue pingar o RH-1', check: (t) => !!N(t, 'RH-1') && !!N(t, 'FIN-1') && !canName(t, 'FIN-1', 'RH-1') && vlanOf(t, 'FIN-1') !== null && vlanOf(t, 'FIN-1') !== vlanOf(t, 'RH-1') },
    ],
    hints: ['Clique no SW-1. Crie as VLANs 10 (FINANCEIRO) e 20 (RH).', 'Mude as portas do FIN-1 e FIN-2 para VLAN 10 e as do RH-1 e RH-2 para VLAN 20.'],
    solve(t) { const s = N(t, 'SW-1'); s.vlans.push({ id: 10, name: 'FINANCEIRO' }, { id: 20, name: 'RH' }); for (const n of ['FIN-1', 'FIN-2']) s.ports[portOf(t, n, 'SW-1')].vlan = 10; for (const n of ['RH-1', 'RH-2']) s.ports[portOf(t, n, 'SW-1')].vlan = 20; },
  },
  {
    id: 'stick', title: 'Roteador entre VLANs', level: 'Avançado',
    story: 'Agora o Financeiro (VLAN 10, 192.168.10.0/24) precisa mandar relatórios para o RH (VLAN 20, 192.168.20.0/24). Só tem um cabo entre o switch e o roteador.',
    teach: 'Com um cabo só, o roteador atende várias VLANs usando subinterfaces (g0/0.10, g0/0.20), uma para cada VLAN, cada uma com o IP de gateway da sua rede. A porta do switch ligada ao roteador vira "trunk": ela carrega todas as VLANs, com etiqueta (tag 802.1Q).',
    build() {
      const t = emptyTopo(); const r = mk(t, 'router', 'R-1', 500, 70); const s = mk(t, 'switch', 'SW-1', 500, 240);
      s.vlans.push({ id: 10, name: 'FINANCEIRO' }, { id: 20, name: 'RH' });
      wire(t, r, s, 'g0/0', 'p8');
      [['FIN-1', 150, '192.168.10.11', '192.168.10.1', 10], ['FIN-2', 350, '192.168.10.12', '192.168.10.1', 10], ['RH-1', 650, '192.168.20.11', '192.168.20.1', 20], ['RH-2', 850, '192.168.20.12', '192.168.20.1', 20]]
        .forEach(([n, x, ip, gw, v], i) => { wire(t, pc(t, n, x, 440, ip, '255.255.255.0', gw), s, undefined, `p${i + 1}`); s.ports[`p${i + 1}`].vlan = v; });
      return t;
    },
    goals: [
      { text: 'O FIN-1 pinga o gateway 192.168.10.1', check: (t) => can(t, 'FIN-1', '192.168.10.1') },
      { text: 'O RH-1 pinga o gateway 192.168.20.1', check: (t) => can(t, 'RH-1', '192.168.20.1') },
      { text: 'O FIN-1 pinga o RH-2', check: (t) => canName(t, 'FIN-1', 'RH-2') },
    ],
    hints: ['No SW-1, coloque a porta p8 (a do roteador) em modo trunk.', 'No R-1, na g0/0, adicione as subinterfaces: VLAN 10 com 192.168.10.1 e VLAN 20 com 192.168.20.1.'],
    solve(t) { N(t, 'SW-1').ports.p8.mode = 'trunk'; N(t, 'R-1').ifaces['g0/0'].subs.push({ vlan: 10, ip: '192.168.10.1', mask: '255.255.255.0' }, { vlan: 20, ip: '192.168.20.1', mask: '255.255.255.0' }); },
  },
  {
    id: 'rotas', title: 'Matriz e filial', level: 'Avançado',
    story: 'A matriz (192.168.1.0/24) e a filial (192.168.2.0/24) foram ligadas por um link 10.0.0.0/30. Os IPs estão certos, mas ninguém de um lado chega no outro.',
    teach: 'Um roteador só conhece de nascença as redes ligadas nele. Para chegar numa rede distante, ele precisa de uma rota estática: "para a rede X, mande para o vizinho Y". E lembre: o pacote precisa ir E voltar, então os dois roteadores precisam de rota.',
    build() {
      const t = emptyTopo(); const m = mk(t, 'router', 'R-MATRIZ', 300, 150), f = mk(t, 'router', 'R-FILIAL', 700, 150);
      setIf(m, 'g0/0', '192.168.1.1'); setIf(m, 'g0/1', '10.0.0.1', '255.255.255.252'); setIf(f, 'g0/0', '192.168.2.1'); setIf(f, 'g0/1', '10.0.0.2', '255.255.255.252');
      wire(t, m, f, 'g0/1', 'g0/1');
      wire(t, m, pc(t, 'PC-MATRIZ', 300, 400, '192.168.1.10', '255.255.255.0', '192.168.1.1'), 'g0/0');
      wire(t, f, pc(t, 'PC-FILIAL', 700, 400, '192.168.2.10', '255.255.255.0', '192.168.2.1'), 'g0/0');
      return t;
    },
    goals: [
      { text: 'O PC-MATRIZ pinga o PC-FILIAL', check: (t) => canName(t, 'PC-MATRIZ', 'PC-FILIAL') },
      { text: 'O PC-FILIAL pinga o PC-MATRIZ', check: (t) => canName(t, 'PC-FILIAL', 'PC-MATRIZ') },
    ],
    hints: ['No R-MATRIZ, adicione a rota: rede 192.168.2.0, máscara 255.255.255.0, via 10.0.0.2.', 'No R-FILIAL, a rota de volta: rede 192.168.1.0, máscara 255.255.255.0, via 10.0.0.1. Teste com tracert.'],
    solve(t) { N(t, 'R-MATRIZ').routes.push({ net: '192.168.2.0', mask: '255.255.255.0', via: '10.0.0.2' }); N(t, 'R-FILIAL').routes.push({ net: '192.168.1.0', mask: '255.255.255.0', via: '10.0.0.1' }); },
  },
  {
    id: 'internet', title: 'Saindo para a internet', level: 'Avançado',
    story: 'O provedor instalou o link. Ele te passou: seu IP é 200.200.200.2/30 e o gateway do provedor é 200.200.200.1. Faça o escritório navegar em www.exemplo.com.br.',
    teach: 'Para sair para a internet o roteador precisa de três coisas: o IP público na porta do provedor, uma rota padrão (0.0.0.0/0) apontando para o provedor e NAT, que troca o IP privado dos computadores pelo IP público na saída. E os PCs precisam de um DNS que resolva nomes da internet (aqui, 8.8.8.8).',
    build() {
      const t = emptyTopo(); const i = mk(t, 'internet', 'INTERNET', 850, 120); const r = mk(t, 'router', 'R-1', 550, 120);
      setIf(r, 'g0/0', '192.168.0.1'); wire(t, r, i, 'g0/2');
      const s = mk(t, 'switch', 'SW-1', 550, 300); wire(t, r, s, 'g0/0');
      wire(t, pc(t, 'PC-1', 350, 470, '192.168.0.11', '255.255.255.0', '192.168.0.1'), s); wire(t, pc(t, 'PC-2', 750, 470, '192.168.0.12', '255.255.255.0', '192.168.0.1'), s);
      return t;
    },
    goals: [
      { text: 'O R-1 pinga o provedor (200.200.200.1)', check: (t) => !!N(t, 'R-1') && ping(t, N(t, 'R-1').id, '200.200.200.1').ok },
      { text: 'O PC-1 pinga 8.8.8.8', check: (t) => can(t, 'PC-1', '8.8.8.8') },
      { text: 'O PC-1 abre www.exemplo.com.br', check: (t) => !!N(t, 'PC-1') && browse(t, N(t, 'PC-1').id, 'www.exemplo.com.br').ok },
      { text: 'O PC-2 abre www.noticias.com.br', check: (t) => !!N(t, 'PC-2') && browse(t, N(t, 'PC-2').id, 'www.noticias.com.br').ok },
    ],
    hints: ['No R-1, porta g0/2: IP 200.200.200.2, máscara 255.255.255.252.', 'Adicione a rota padrão: rede 0.0.0.0, máscara 0.0.0.0, via 200.200.200.1. Ligue o NAT com a porta de saída g0/2.', 'Nos PCs, DNS = 8.8.8.8.'],
    solve(t) { const r = N(t, 'R-1'); setIf(r, 'g0/2', '200.200.200.2', '255.255.255.252'); r.routes.push({ net: '0.0.0.0', mask: '0.0.0.0', via: '200.200.200.1' }); r.nat = { on: true, outside: 'g0/2' }; N(t, 'PC-1').dns = '8.8.8.8'; N(t, 'PC-2').dns = '8.8.8.8'; },
  },
  {
    id: 'chamado', title: 'Chamado: o Financeiro não abre os arquivos', level: 'Avançado',
    story: 'Chamado #2077 (urgente): "Ninguém do Financeiro consegue abrir \\\\arquivos\\financeiro desde a mudança de rack." Tem mais de um problema. Investigue com ping, nslookup e tracert.',
    teach: 'Na hora de resolver um chamado de rede, vá de baixo para cima: cabo e VLAN, depois IP e máscara, depois gateway, depois DNS, e por último o serviço. Cada camada depende da anterior.',
    build() {
      const t = emptyTopo(); const r = mk(t, 'router', 'R-1', 500, 70); const s = mk(t, 'switch', 'SW-1', 500, 240);
      s.vlans.push({ id: 10, name: 'FINANCEIRO' }, { id: 30, name: 'SERVIDORES' });
      wire(t, r, s, 'g0/0', 'p8'); s.ports.p8.mode = 'trunk';
      r.ifaces['g0/0'].subs.push({ vlan: 10, ip: '192.168.10.1', mask: '255.255.255.0' }, { vlan: 30, ip: '192.168.30.1', mask: '255.255.255.0' });
      const srv = mk(t, 'server', 'SRV-ARQ', 850, 420, { ip: '192.168.30.10', gw: '' });
      srv.services.dns = { on: true, records: [{ name: 'intranet', ip: '192.168.30.10' }], forwarder: '' };
      srv.services.files = { on: true, shares: [{ name: 'financeiro', files: ['folha-dezembro.xlsx', 'notas-fiscais.zip', 'orcamento-2027.xlsx'] }, { name: 'publico', files: ['ramais.pdf'] }] };
      wire(t, srv, s, undefined, 'p6'); s.ports.p6.vlan = 30;
      wire(t, pc(t, 'FIN-1', 200, 440, '192.168.10.11', '255.255.255.0', '192.168.10.1', { dns: '192.168.30.10' }), s, undefined, 'p1'); s.ports.p1.vlan = 10;
      wire(t, pc(t, 'FIN-2', 450, 440, '192.168.10.12', '255.255.255.0', '192.168.10.1', { dns: '192.168.30.10' }), s, undefined, 'p2'); s.ports.p2.vlan = 1;
      return t;
    },
    goals: [
      { text: 'O FIN-1 abre \\\\arquivos\\financeiro', check: (t) => !!N(t, 'FIN-1') && share(t, N(t, 'FIN-1').id, '\\\\arquivos\\financeiro').ok },
      { text: 'O FIN-2 abre \\\\arquivos\\financeiro', check: (t) => !!N(t, 'FIN-2') && share(t, N(t, 'FIN-2').id, '\\\\arquivos\\financeiro').ok },
    ],
    hints: ['Comece pelo FIN-1: ping 192.168.30.10. Ele chega, mas a resposta não volta. Por quê? Olhe o gateway do SRV-ARQ.', 'nslookup arquivos: o DNS não conhece esse nome. Crie o registro arquivos → 192.168.30.10 no SRV-ARQ.', 'O FIN-2 nem pinga o gateway: confira a VLAN da porta dele no switch.'],
    solve(t) { N(t, 'SRV-ARQ').gw = '192.168.30.1'; N(t, 'SRV-ARQ').services.dns.records.push({ name: 'arquivos', ip: '192.168.30.10' }); N(t, 'SW-1').ports.p2.vlan = 10; },
  },
  {
    id: 'final', title: 'Desafio: escritório completo', level: 'Desafio',
    story: 'Monte do zero a rede de um escritório: Financeiro e RH em VLANs separadas, IP automático, servidor com DNS e intranet, e internet para todo mundo. Você escolhe os IPs.',
    teach: 'Juntando tudo: switch com VLANs, roteador com subinterfaces e DHCP para cada VLAN, servidor DNS com encaminhador para a internet, rota padrão e NAT. Use as missões anteriores como cola.',
    build() { const t = emptyTopo(); mk(t, 'internet', 'INTERNET', 900, 90); return t; },
    goals: [
      { text: 'Um PC chamado FIN-1 e um chamado RH-1, em VLANs diferentes', check: (t) => vlanOf(t, 'FIN-1') !== null && vlanOf(t, 'RH-1') !== null && vlanOf(t, 'FIN-1') !== vlanOf(t, 'RH-1') },
      { text: 'FIN-1 e RH-1 recebem IP por DHCP', check: (t) => ['FIN-1', 'RH-1'].every((n) => N(t, n)?.ipMode === 'dhcp' && hostConf(N(t, n)) && !hostConf(N(t, n)).apipa) },
      { text: 'O FIN-1 pinga o RH-1', check: (t) => canName(t, 'FIN-1', 'RH-1') },
      { text: 'Um servidor SRV com DNS: o FIN-1 abre intranet.empresa.local', check: (t) => !!N(t, 'FIN-1') && browse(t, N(t, 'FIN-1').id, 'intranet.empresa.local').ok },
      { text: 'O RH-1 abre www.exemplo.com.br', check: (t) => !!N(t, 'RH-1') && browse(t, N(t, 'RH-1').id, 'www.exemplo.com.br').ok },
    ],
    hints: ['Monte: INTERNET — roteador — switch. No switch: VLAN 10 (FIN), 20 (RH), 30 (servidor), porta do roteador em trunk.', 'No roteador: subinterfaces .10/.20/.30, um escopo DHCP para a VLAN 10 e outro para a 20 (DNS = IP do servidor), porta da internet 200.200.200.2/30, rota padrão via 200.200.200.1 e NAT.', 'No servidor: IP fixo na VLAN 30, DNS ligado com o registro intranet.empresa.local, encaminhador 8.8.8.8 e web ligado.'],
    solve(t) {
      const i = N(t, 'INTERNET'); const r = mk(t, 'router', 'R-1', 600, 90); const s = mk(t, 'switch', 'SW-1', 600, 260);
      wire(t, r, i, 'g0/2'); setIf(r, 'g0/2', '200.200.200.2', '255.255.255.252'); r.routes.push({ net: '0.0.0.0', mask: '0.0.0.0', via: '200.200.200.1' }); r.nat = { on: true, outside: 'g0/2' };
      wire(t, r, s, 'g0/0', 'p8'); s.ports.p8.mode = 'trunk'; s.vlans.push({ id: 10, name: 'FIN' }, { id: 20, name: 'RH' }, { id: 30, name: 'SRV' });
      for (const v of [10, 20, 30]) r.ifaces['g0/0'].subs.push({ vlan: v, ip: `192.168.${v}.1`, mask: '255.255.255.0' });
      for (const v of [10, 20]) r.dhcp.push({ net: `192.168.${v}.0`, mask: '255.255.255.0', start: `192.168.${v}.100`, end: `192.168.${v}.200`, gw: `192.168.${v}.1`, dns: '192.168.30.10' });
      const srv = mk(t, 'server', 'SRV', 900, 430, { ip: '192.168.30.10', gw: '192.168.30.1' });
      srv.services.dns = { on: true, records: [{ name: 'intranet.empresa.local', ip: '192.168.30.10' }], forwarder: '8.8.8.8' }; srv.services.web = { on: true, title: 'Intranet' };
      wire(t, srv, s, undefined, 'p3'); s.ports.p3.vlan = 30;
      wire(t, mk(t, 'pc', 'FIN-1', 300, 430, { ipMode: 'dhcp' }), s, undefined, 'p1'); s.ports.p1.vlan = 10;
      wire(t, mk(t, 'pc', 'RH-1', 600, 430, { ipMode: 'dhcp' }), s, undefined, 'p2'); s.ports.p2.vlan = 20;
      refreshLeases(t);
    },
  },
];

export const progress = (m, t) => m.goals.map((g) => { try { return !!g.check(t); } catch { return false; } });
export { TYPES };
