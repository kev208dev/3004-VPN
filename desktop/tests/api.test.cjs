// Checks which addresses the renderer API client contacts, using a fake fetch.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/api.ts'), 'utf-8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

const EXTERNAL = 'https://demo.trycloudflare.com';
const INTERNAL = 'http://10.77.0.1:8000';

function load({ ready, respond }) {
  const calls = [];
  const mod = { exports: {} };
  const window = { vpnDesktop: { isInternalGatewayReady: async () => ready } };
  const fetch = async (url) => {
    calls.push(new URL(url).origin);
    return respond(url);
  };
  new Function('module', 'exports', 'window', 'fetch', outputText)(mod, mod.exports, window, fetch);
  return { api: mod.exports, calls };
}
const down = () => {
  throw new TypeError('network down');
};
const ok = () => new Response('{}', { headers: { 'content-type': 'application/json' } });
const internalOnly = (url) => (url.startsWith(INTERNAL) ? ok() : down());

test('login is never resent to the internal address', async () => {
  for (const ready of [false, true]) {
    for (const respond of [down, () => new Response('', { status: 502 })]) {
      const { api, calls } = load({ ready, respond });
      await assert.rejects(api.apiClient.login(EXTERNAL, 'admin', 'pw'));
      await assert.rejects(api.apiClient.register(EXTERNAL, 'user', 'pw', 'code'));
      assert.deepEqual(calls, [EXTERNAL, EXTERNAL]);
    }
  }
});

test('nothing goes to the internal address without a verified tunnel', async () => {
  const { api, calls } = load({ ready: false, respond: ok });
  api.hintPreferInternalGateway();
  await assert.rejects(api.apiClient.login(INTERNAL, 'admin', 'pw'), { status: 0 });
  await assert.rejects(api.apiClient.getMe(INTERNAL, 'token'), { status: 0 });
  await api.apiClient.getMe(EXTERNAL, 'token');
  assert.deepEqual(calls, [EXTERNAL]);
});

test('a verified tunnel still gives failover and direct access', async () => {
  const { api, calls } = load({ ready: true, respond: internalOnly });
  await api.apiClient.getMe(EXTERNAL, 'token');
  await api.apiClient.login(INTERNAL, 'admin', 'pw');
  await api.apiClient.changePassword(EXTERNAL, 'token', 'old', 'new');
  assert.deepEqual(calls, [EXTERNAL, INTERNAL, INTERNAL, INTERNAL]);
});
