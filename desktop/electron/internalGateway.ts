import type { NetworkInterfaceInfo } from 'os';

const GATEWAY_IP = '10.77.0.1';

function toInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) | Number(part), 0) >>> 0;
}

/**
 * True only when plain-HTTP traffic to 10.77.0.1 is certain to travel inside our WireGuard tunnel.
 *
 * Anyone can run a Wi-Fi network that uses 10.77.0.0/24, so "the address answers" proves nothing.
 * We require our own tunnel interface to be up with the assigned home-node address, and no other
 * interface to be on a network containing 10.77.0.1 (its more specific route would win).
 */
export function isInternalGatewayTunneled(
  tunnel: { connected: boolean; assignedIp: string | null },
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>
): boolean {
  if (!tunnel.connected || !tunnel.assignedIp?.startsWith('10.77.0.')) return false;
  let tunnelUp = false;
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4') continue;
      const isTunnel =
        a.address === tunnel.assignedIp &&
        (a.netmask === '255.255.255.255' || /^(utun\d+|wg3004|3004VPN)$/.test(name));
      if (isTunnel) {
        tunnelUp = true;
      } else if (((toInt(a.address) ^ toInt(GATEWAY_IP)) & toInt(a.netmask)) === 0) {
        return false;
      }
    }
  }
  return tunnelUp;
}
