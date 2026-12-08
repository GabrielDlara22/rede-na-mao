// Utilidades de endereçamento IPv4: conversão, máscara, rede, broadcast, IP privado.

/** "192.168.0.10" → número (0..2^32-1) ou null se inválido. */
export function parseIp(s) {
  if (typeof s !== 'string') return null;
  const p = s.trim().split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) {
    if (!/^\d{1,3}$/.test(x)) return null;
    const v = Number(x);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

export const ipStr = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

/** Máscara → prefixo (/24) ou null se não for uma máscara contínua válida. */
export function maskPrefix(mask) {
  const n = typeof mask === 'number' ? mask : parseIp(mask);
  if (n === null) return null;
  const bits = n.toString(2).padStart(32, '0');
  if (!/^1*0*$/.test(bits)) return null;
  return bits.indexOf('0') === -1 ? 32 : bits.indexOf('0');
}

export const prefixMask = (p) => (p === 0 ? 0 : (2 ** 32 - 2 ** (32 - p)));
export const maskStr = (p) => ipStr(prefixMask(p));

/** Endereço de rede (número) de um IP com uma máscara (strings). */
export function network(ip, mask) {
  const a = parseIp(ip), p = maskPrefix(mask);
  if (a === null || p === null) return null;
  const size = 2 ** (32 - p);
  return Math.floor(a / size) * size;
}

export function broadcast(ip, mask) {
  const n = network(ip, mask), p = maskPrefix(mask);
  return n === null ? null : n + 2 ** (32 - p) - 1;
}

/** IP (string) pertence à rede net/mask? */
export function inNet(ip, net, mask) {
  const a = parseIp(ip), n = network(net, mask), p = maskPrefix(mask);
  if (a === null || n === null) return false;
  const size = 2 ** (32 - p);
  return a >= n && a < n + size;
}

export const sameNet = (a, b, mask) => inNet(a, b, mask);

/** IP válido para um computador nessa rede (não é o endereço de rede nem o broadcast). */
export function hostUsable(ip, mask) {
  const a = parseIp(ip), p = maskPrefix(mask);
  if (a === null || p === null) return false;
  if (p >= 31) return true;
  return a !== network(ip, mask) && a !== broadcast(ip, mask);
}

export function isPrivate(ip) {
  const a = parseIp(ip);
  if (a === null) return false;
  return inNet(ip, '10.0.0.0', '255.0.0.0') || inNet(ip, '172.16.0.0', '255.240.0.0') || inNet(ip, '192.168.0.0', '255.255.0.0') || inNet(ip, '169.254.0.0', '255.255.0.0');
}

export const cidr = (ip, mask) => `${ipStr(network(ip, mask))}/${maskPrefix(mask)}`;
