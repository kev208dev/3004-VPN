/**
 * Strict allowlist for WireGuard configs received from the control server or read from disk.
 *
 * wg-quick runs PreUp/PostUp/PreDown/PostDown as root, so a config is never passed on as-is: it is
 * parsed, checked value by value, and rebuilt from the known-safe keys only. The macOS helper repeats
 * this check on its own side (macHelper.ts), because any local program can call the helper directly.
 */

const IPV4 = String.raw`\d{1,3}(?:\.\d{1,3}){3}`;
const IPV6 = String.raw`[0-9a-fA-F:.]*:[0-9a-fA-F:.]*`;
const WG_KEY = /^[A-Za-z0-9+/]{43}=$/;
const CIDR_LIST = new RegExp(`^(?:(?:${IPV4}|${IPV6})(?:/\\d{1,3})?(?:\\s*,\\s*(?!$)|$))+$`);
const IP_LIST = new RegExp(`^(?:(?:${IPV4}|${IPV6})(?:\\s*,\\s*(?!$)|$))+$`);
const ENDPOINT = /^(?:[A-Za-z0-9][A-Za-z0-9.-]*|\[[0-9a-fA-F:.]+\]):\d{1,5}$/;
const NUMBER = /^\d{1,5}$/;

type Section = 'interface' | 'peer';

const RULES: Record<Section, Record<string, [name: string, pattern: RegExp]>> = {
  interface: {
    privatekey: ['PrivateKey', WG_KEY],
    address: ['Address', CIDR_LIST],
    dns: ['DNS', IP_LIST],
    mtu: ['MTU', NUMBER],
  },
  peer: {
    publickey: ['PublicKey', WG_KEY],
    presharedkey: ['PresharedKey', WG_KEY],
    endpoint: ['Endpoint', ENDPOINT],
    allowedips: ['AllowedIPs', CIDR_LIST],
    persistentkeepalive: ['PersistentKeepalive', NUMBER],
  },
};

export function rebuildSafeWireGuardConfig(configText: string): string {
  const reject = (reason: string): never => {
    throw new Error(`안전하지 않은 WireGuard 설정이라 연결을 중단했습니다: ${reason}`);
  };
  const values: Record<Section, Map<string, string>> = { interface: new Map(), peer: new Map() };
  const seen = new Set<Section>();
  let section: Section | null = null;

  for (const raw of configText.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;

    const header = line.match(/^\[(\w+)\]$/);
    if (header) {
      const name = header[1].toLowerCase();
      if ((name !== 'interface' && name !== 'peer') || seen.has(name)) return reject('잘못된 섹션');
      section = name;
      seen.add(name);
      continue;
    }

    const eq = line.indexOf('=');
    if (!section || eq < 0) return reject('해석할 수 없는 줄');
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim();
    const rule = Object.prototype.hasOwnProperty.call(RULES[section], key) ? RULES[section][key] : null;
    // Names only: values may contain keys and must not end up in error messages
    if (!rule) return reject('허용되지 않은 항목');
    if (values[section].has(rule[0])) return reject(`${rule[0]} 중복`);
    if (!rule[1].test(value)) return reject(`${rule[0]} 형식 오류`);
    values[section].set(rule[0], value);
  }

  for (const required of ['PrivateKey', 'Address']) {
    if (!values.interface.has(required)) return reject(`${required} 없음`);
  }
  for (const required of ['PublicKey', 'Endpoint', 'AllowedIPs']) {
    if (!values.peer.has(required)) return reject(`${required} 없음`);
  }

  const render = (s: Section) => [...values[s]].map(([k, v]) => `${k} = ${v}`).join('\n');
  return `[Interface]\n${render('interface')}\n\n[Peer]\n${render('peer')}\n`;
}
