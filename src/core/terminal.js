// Prompt de comando dos computadores (estilo Windows): ipconfig, ping, tracert, nslookup, arp, navegar e dir.
import { dev, hostConf, renew, release, ping, forward, resolve, browse, share, domains, endpoints, TYPES } from './net.js';
import { parseIp } from './ip.js';

const tip = (s) => `\n  💡 ${s}`;

export const HELP = `Comandos disponíveis:
  ipconfig              mostra o IP, a máscara e o gateway
  ipconfig /all         mostra também DNS, DHCP e o servidor que deu o IP
  ipconfig /release     devolve o IP recebido por DHCP
  ipconfig /renew       pede um IP novo ao DHCP
  ping <ip ou nome>     testa se o destino responde (ida e volta)
  tracert <ip ou nome>  mostra por quais roteadores o pacote passa
  nslookup <nome>       pergunta ao DNS qual é o IP de um nome
  arp -a                lista quem esta máquina enxerga na rede local
  navegar <site>        abre um site (ex.: navegar www.exemplo.com.br)
  dir \\\\servidor\\pasta   lista uma pasta compartilhada
  hostname              nome desta máquina
  cls                   limpa a tela`;

export function run(t, id, line) {
  const d = dev(t, id);
  const [cmd = '', ...args] = line.trim().split(/\s+/);
  const c = cmd.toLowerCase();
  const arg = args.join(' ');
  switch (c) {
    case '': return '';
    case 'help': case 'ajuda': case '?': return HELP;
    case 'hostname': return d.name;
    case 'ipconfig': return ipconfig(t, d, (args[0] ?? '').toLowerCase());
    case 'ping': return doPing(t, d, args.filter((a) => !a.startsWith('-'))[0]);
    case 'tracert': case 'traceroute': return doTrace(t, d, args[0]);
    case 'nslookup': return doLookup(t, d, args[0]);
    case 'arp': return doArp(t, d);
    case 'navegar': case 'start': case 'abrir': return doBrowse(t, d, arg);
    case 'dir': case 'explorer': return doShare(t, d, arg);
    default: return `'${cmd}' não é reconhecido como um comando interno.\nDigite "ajuda" para ver os comandos.`;
  }
}

function ipconfig(t, d, opt) {
  if (opt === '/release') {
    if (d.ipMode !== 'dhcp') return 'Esta placa usa IP fixo; não há concessão DHCP para liberar.';
    release(t, d.id);
    return 'Endereço IP liberado. A placa ficou sem IP.';
  }
  if (opt === '/renew') {
    if (d.ipMode !== 'dhcp') return 'Esta placa usa IP fixo. Para usar DHCP, mude a configuração para "Automático (DHCP)".';
    const r = renew(t, d.id);
    return `${r.msg}\n\n${ipconfig(t, d, '')}`;
  }
  const c = hostConf(d);
  const plugged = !!t.links.find((l) => (l.a.dev === d.id || l.b.dev === d.id));
  const lines = ['Configuração de IP do Windows', '', 'Adaptador Ethernet:', ''];
  if (!plugged) return [...lines, '   Estado da mídia. . . . . . . . . . : mídia desconectada'].join('\n');
  if (!c) lines.push('   Endereço IPv4. . . . . . . . . . . : (nenhum)');
  else {
    if (c.apipa) lines.push('   Endereço IPv4 de configuração automática: ' + c.ip);
    else lines.push(`   Endereço IPv4. . . . . . . . . . . : ${c.ip}`);
    lines.push(`   Máscara de Sub-rede . . . . . . . . : ${c.mask}`, `   Gateway Padrão. . . . . . . . . . . : ${c.gw || ''}`);
  }
  if (opt === '/all') {
    lines.push(`   DHCP Habilitado . . . . . . . . . . : ${d.ipMode === 'dhcp' ? 'Sim' : 'Não'}`);
    if (c?.server) lines.push(`   Servidor DHCP . . . . . . . . . . . : ${c.server}`);
    lines.push(`   Servidores DNS. . . . . . . . . . . : ${c?.dns || ''}`);
    lines.splice(2, 0, `   Nome do host. . . . . . . . . . . . : ${d.name}`, '');
  }
  return lines.join('\n');
}

function target(t, d, name) {
  if (!name) return { error: 'Informe o destino. Exemplo: ping 192.168.0.1' };
  if (parseIp(name)) return { ip: name };
  const r = resolve(t, d.id, name);
  if (!r.ok) return { error: `A solicitação não pôde encontrar o host ${name}. Verifique o nome e tente novamente.${tip(r.reason)}` };
  return { ip: r.ip, name };
}

function doPing(t, d, name) {
  const tg = target(t, d, name);
  if (tg.error) return tg.error;
  const head = `Disparando ${tg.name ? `${tg.name} [${tg.ip}]` : tg.ip} com 32 bytes de dados:`;
  const r = ping(t, d.id, tg.ip);
  if (r.ok) {
    const ms = r.public ? 18 : 1 + r.hops.length * 2;
    const ttl = (r.public ? 64 : 128) - r.hops.length;
    const line = `Resposta de ${tg.ip}: bytes=32 ${ms <= 1 ? 'tempo<1ms' : `tempo=${ms}ms`} TTL=${ttl}`;
    return [head, line, line, line, line, '', `Estatísticas do Ping para ${tg.ip}:`, '    Pacotes: Enviados = 4, Recebidos = 4, Perdidos = 0 (0% de perda)', r.conflict ? tip('Atenção: mais de um equipamento responde por esse IP (IP duplicado).') : ''].join('\n').trimEnd();
  }
  const msg = r.stage === 'ida' && r.at?.type === 'router' ? `Resposta de ${routerIp(t, r)}: Host de destino inacessível.` : 'Esgotado o tempo limite do pedido.';
  return [head, msg, msg, msg, msg, '', `Estatísticas do Ping para ${tg.ip}:`, '    Pacotes: Enviados = 4, Recebidos = 0, Perdidos = 4 (100% de perda)', tip(r.reason)].join('\n');
}

function routerIp(t, r) {
  const h = r.hops[r.hops.length - 1];
  return h?.ip ?? '?';
}

function doTrace(t, d, name) {
  const tg = target(t, d, name);
  if (tg.error) return tg.error;
  const r = forward(t, d.id, tg.ip);
  const out = [`Rastreando a rota para ${tg.name ? `${tg.name} [${tg.ip}]` : tg.ip}`, 'com no máximo 30 saltos:', ''];
  r.hops.forEach((h, i) => {
    const x = dev(t, h.dev);
    const ms = `${1 + i * 2} ms`.padStart(6);
    out.push(`  ${String(i + 1).padStart(2)} ${ms} ${ms} ${ms}  ${h.ip}${x && x.type !== 'internet' ? `  (${x.name})` : ''}`);
  });
  if (r.ok && !r.hops.length) out.push(`   1    <1 ms   <1 ms   <1 ms  ${tg.ip}`);
  if (!r.ok) { out.push(`  ${String(r.hops.length + 1).padStart(2)}     *        *        *     Esgotado o tempo limite do pedido.`); out.push(tip(r.reason)); }
  else out.push('', 'Rastreamento concluído.');
  return out.join('\n');
}

function doLookup(t, d, name) {
  if (!name) return 'Uso: nslookup <nome>';
  const c = hostConf(d);
  const head = `Servidor:  ${c?.dns || 'Desconhecido'}`;
  const r = resolve(t, d.id, name);
  if (!r.ok) return `${head}\n\n*** ${c?.dns || 'O servidor'} não encontrou ${name}: ${r.nx ? 'Non-existent domain' : 'Tempo esgotado'}${tip(r.reason)}`;
  return `${head}\nEndereço:  ${r.server ?? c.dns}\n\nNome:      ${name}\nEndereço:  ${r.ip}`;
}

function doArp(t, d) {
  const c = hostConf(d);
  if (!c) return 'Nenhuma entrada ARP encontrada.';
  const dom = domains(t);
  const mine = dom(`${d.id}|eth0`);
  const rows = endpoints(t).filter((e) => e.dev !== d.id && dom(e.key) === mine);
  if (!rows.length) return `Interface: ${c.ip}\n  (ninguém na rede local)`;
  return [`Interface: ${c.ip}`, '  Endereço IP           Equipamento', ...rows.map((e) => `  ${e.ip.padEnd(20)}  ${dev(t, e.dev).name}`)].join('\n');
}

function doBrowse(t, d, url) {
  if (!url) return 'Uso: navegar <site>   (ex.: navegar www.exemplo.com.br)';
  const r = browse(t, d.id, url);
  return r.ok ? `🌐 Página aberta: "${r.title}" (${r.ip})` : `❌ Não foi possível abrir ${url}.${tip(r.reason)}`;
}

function doShare(t, d, path) {
  if (!path.startsWith('\\\\')) return 'Uso: dir \\\\servidor\\pasta';
  const r = share(t, d.id, path);
  if (!r.ok) return `O caminho de rede não foi encontrado.${tip(r.reason)}`;
  return [` Pasta de ${path}`, '', ...r.files.map((f) => `   ${f}`), '', `   ${r.files.length} arquivo(s)`].join('\n');
}
