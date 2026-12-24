// Run with `npm test`. Exercises the root helper with stubbed system tools, so no VPN or root is needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { rebuildSafeWireGuardConfig } = require('../dist-electron/wgConfig.js');
const { isInternalGatewayTunneled } = require('../dist-electron/internalGateway.js');
const { buildMacHelperScript, MAC_HELPER_VERSION } = require('../dist-electron/macHelper.js');

const KEY = Buffer.alloc(32, 7).toString('base64');
const GOOD = `# 삼천포(3004) VPN | 본사
[Interface]
PrivateKey = ${KEY}
Address = 10.77.0.8/32
DNS = 1.1.1.1, 8.8.8.8

[Peer]
PublicKey = ${KEY}
PresharedKey = ${KEY}
Endpoint = vpn.example.org:51820
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
`;
const withInterfaceLine = (line) => GOOD.replace('[Interface]\n', `[Interface]\n${line}\n`);
const BAD = {
  PostUp: withInterfaceLine('PostUp = touch @PWNED@'),
  'lowercase hook': withInterfaceLine('  postdown=touch @PWNED@'),
  'hook after CR': GOOD.replace('본사', '본사\rPostUp = touch @PWNED@').replace('# 삼', '[Interface]\n# 삼'),
  'hook in second interface section': `${GOOD}\n[Interface]\nPreUp = touch @PWNED@\n`,
  SaveConfig: withInterfaceLine('SaveConfig = true'),
  Table: withInterfaceLine('Table = off'),
  'shell in address': GOOD.replace('10.77.0.8/32', '$(touch @PWNED@)'),
  'option as endpoint': GOOD.replace('vpn.example.org', '-x'),
  'bad key': GOOD.replace(`PublicKey = ${KEY}`, 'PublicKey = nope'),
  'no private key': GOOD.replace(`PrivateKey = ${KEY}\n`, ''),
  empty: '',
};

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vpn3004-'));
  const bin = path.join(root, 'bin');
  const at = (...p) => path.join(root, ...p);
  for (const d of ['bin', 'run', 'db', 'legacy']) fs.mkdirSync(at(d));
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  // Like the real wg-quick, this one executes hooks found in the config
  stub('wg-quick', `echo "$1 $2" >> "${at('wg.log')}"; cp "$2" "${at('last-')}$1"
sed -n 's/^ *[Pp][A-Za-z]*\\([Uu][Pp]\\|[Dd]own\\) *= *//p' "$2" | sh`);
  stub('networksetup', `echo "$*" >> "${at('dns.log')}"; case "$1" in -getdnsservers) echo "There aren't any DNS Servers set on Wi-Fi.";; esac`);
  stub('dscacheutil', 'case "$1" in -q) echo "ip_address: 203.0.113.9";; esac');
  for (const n of ['killall', 'route', 'sleep']) stub(n, 'exit 0');
  const script = buildMacHelperScript()
    .replaceAll('/usr/local/libexec/vpn3004-wg', bin)
    .replaceAll('/var/db/vpn3004', at('db', 'state'))
    .replaceAll('/usr/local/etc/wireguard', at('legacy'))
    .replaceAll('/var/run/', `${at('run')}/`);
  fs.writeFileSync(at('helper'), script, { mode: 0o755 });
  const run = (action, input = '', shell = 'sh') =>
    spawnSync(shell, [at('helper'), action], { input, encoding: 'utf-8' });
  const read = (...p) => fs.readFileSync(at(...p), 'utf-8');
  return { root, at, run, read, pwned: () => fs.existsSync(at('pwned')) };
}
const arm = (conf, box) => conf.replaceAll('@PWNED@', box.at('pwned'));

test('config allowlist keeps normal configs and rejects everything else', () => {
  const out = rebuildSafeWireGuardConfig(GOOD);
  for (const line of GOOD.split('\n').filter((l) => l.includes(' = '))) assert.ok(out.includes(line), line);
  assert.equal(rebuildSafeWireGuardConfig(GOOD.replaceAll('\n', '\r\n')), out);
  for (const [name, conf] of Object.entries(BAD)) assert.throws(() => rebuildSafeWireGuardConfig(conf), name);
});

test('helper brings a normal tunnel up, reconnects and tears down', () => {
  const box = sandbox();
  assert.equal(box.run('version').stdout.trim(), MAC_HELPER_VERSION);
  const up = box.run('up', GOOD);
  assert.equal(up.status, 0, up.stderr);
  const conf = box.read('last-up');
  assert.match(conf, /^Endpoint = 203\.0\.113\.9:51820$/m);
  assert.match(conf, /^MTU = 1380$/m);
  assert.match(conf, /^AllowedIPs = 0\.0\.0\.0\/0, ::\/0$/m);
  assert.doesNotMatch(conf, /DNS/);
  assert.match(box.read('dns.log'), /-setdnsservers Wi-Fi 1\.1\.1\.1 +8\.8\.8\.8/);
  const cached = box.run('up-cached');
  assert.equal(cached.status, 0, cached.stderr);
  assert.equal(cached.stdout.trim(), '10.77.0.8');
  assert.equal(box.run('down').status, 0);
  assert.match(box.read('dns.log'), /-setdnsservers Wi-Fi Empty\n.*\n$/);
  assert.equal(fs.statSync(box.at('db', 'state')).mode & 0o777, 0o700);
  assert.equal(fs.statSync(box.at('db', 'state', 'wg3004.conf')).mode & 0o777, 0o600);
});

test('helper rejects unsafe configs before touching the network', () => {
  for (const [name, conf] of Object.entries(BAD)) {
    const box = sandbox();
    const res = box.run('up', arm(conf, box));
    assert.equal(res.status, 5, name);
    assert.equal(box.pwned(), false, name);
    assert.equal(fs.existsSync(box.at('wg.log')), false, name);
  }
});

test('helper re-checks files left by older versions', () => {
  const evil = sandbox();
  fs.writeFileSync(evil.at('legacy', 'wg3004.orig.conf'), arm(BAD.PostUp, evil));
  fs.writeFileSync(evil.at('legacy', 'wg3004.conf'), arm(BAD['lowercase hook'], evil));
  fs.writeFileSync(evil.at('legacy', 'wifi-dns.bak'), '-evil $(id)');
  assert.equal(evil.run('up-cached').status, 3);
  assert.equal(evil.run('down').status, 0);
  assert.equal(evil.pwned(), false);
  assert.doesNotMatch(evil.read('dns.log'), /evil/);

  const good = sandbox();
  fs.writeFileSync(good.at('legacy', 'wg3004.orig.conf'), GOOD);
  fs.writeFileSync(good.at('legacy', 'wifi-dns.bak'), '192.168.0.1 ');
  assert.equal(good.run('up-cached').stdout.trim(), '10.77.0.8');
  assert.equal(good.run('down').status, 0);
  assert.match(good.read('dns.log'), /-setdnsservers Wi-Fi 192\.168\.0\.1/);
});

test('helper PATH has no user-writable Homebrew directories', () => {
  assert.doesNotMatch(buildMacHelperScript(), /homebrew|\/usr\/local\/bin/);
});

test('internal gateway is used only when the tunnel really carries it', () => {
  const v4 = (address, netmask) => [{ address, netmask, family: 'IPv4' }];
  const up = { connected: true, assignedIp: '10.77.0.8' };
  const wifi = v4('192.168.0.5', '255.255.255.0');
  const tun = v4('10.77.0.8', '255.255.255.255');
  assert.equal(isInternalGatewayTunneled(up, { en0: wifi, utun4: tun }), true);
  assert.equal(isInternalGatewayTunneled(up, { 'Wi-Fi': wifi, '3004VPN': tun }), true);
  assert.equal(isInternalGatewayTunneled({ ...up, connected: false }, { en0: wifi, utun4: tun }), false);
  assert.equal(isInternalGatewayTunneled(up, { en0: wifi }), false, 'tunnel interface is gone');
  assert.equal(isInternalGatewayTunneled(up, { en0: v4('10.77.0.8', '255.255.255.0') }), false, 'hostile Wi-Fi');
  assert.equal(isInternalGatewayTunneled(up, { en0: v4('10.77.0.50', '255.255.255.0'), utun4: tun }), false, 'overlap');
  const remote = { connected: true, assignedIp: '10.79.0.2' };
  assert.equal(isInternalGatewayTunneled(remote, { utun4: v4('10.79.0.2', '255.255.255.255') }), false, 'other node');
});
