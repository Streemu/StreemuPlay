import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// ---------- Empacotamento (sem a CLI da LG) ----------
const out = mkdtempSync(join(tmpdir(), 'streemuplay-webos-'));
try {
  execFileSync(process.execPath, ['scripts/Empacotar-WebOS.mjs', '--stage-only', '--out', out], { stdio: 'pipe' });
  const stage = join(out, 'webos-staging'), read = name => readFileSync(join(stage, name), 'utf8');

  // tv/ não muda: o pacote leva cópias.
  for (const name of ['app.js', 'platform.js', 'presentation.js', 'first-run.js'])
    assert.equal(read(name), readFileSync('tv/' + name, 'utf8'), name + ' copiado sem alteração');

  const html = read('index.html');
  assert.ok(!html.includes('$WEBAPIS'), 'sem Web APIs Samsung');
  assert.ok(html.indexOf('src="webos-adapter.js"') > html.indexOf('src="diagnostics.js"'), 'adaptador depois do diagnóstico');
  assert.ok(html.indexOf('src="webos-adapter.js"') < html.indexOf('src="platform.js"'), 'adaptador antes de platform.js');
  assert.ok(html.includes('<script src="flex-gap.js"></script></body>') && html.includes('href="webos.css"></head>'));

  const version = /<widget[^>]*\sversion="([\d.]+)"/.exec(readFileSync('tv/config.xml', 'utf8'))[1];
  const appinfo = JSON.parse(read('appinfo.json'));
  assert.equal(appinfo.version, version, 'versão vem de tv/config.xml');
  assert.equal(appinfo.id, 'com.streemu.play');
  assert.equal(appinfo.disableBackHistoryAPI, true, 'Voltar chega ao app');

  // CSS para Chromium 79: nenhum `inset`, nenhuma lista misturando :focus-visible com outros seletores.
  for (const name of ['style.css', 'controller-art.css']) {
    const css = read(name), original = readFileSync('tv/' + name, 'utf8');
    assert.ok(!/(^|[;{\s])inset\s*:/.test(css), name + ' sem inset');
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, name + ' com chaves balanceadas');
    for (const rule of css.match(/[^{}]+\{/g) || []) {
      const selectors = rule.slice(0, -1).split(',');
      if (selectors.some(s => s.includes(':focus-visible'))) assert.equal(selectors.length, 1, 'focus-visible isolado: ' + rule);
    }
    // Nenhuma declaração some: as de `inset` viram os quatro lados.
    const declarations = text => (text.match(/[a-z-]+\s*:[^;{}]+/g) || []).length;
    assert.ok(declarations(css) >= declarations(original), name + ' sem perda de declarações');
  }
  const style = read('style.css');
  assert.ok(style.includes('button.controller-focused:not(.game-tile):not(:disabled),input.controller-focused{'), 'destaque do controle sobrevive sem :focus-visible');
  assert.ok(style.includes('.live-frame{position:absolute;top:0;right:0;bottom:0;left:0;'), 'inset:0 expandido');
  assert.ok(style.includes('inset:-7px') === false && style.includes('top:-7px;right:-7px;bottom:-7px;left:-7px'), 'inset negativo expandido');
} finally { rmSync(out, { recursive: true, force: true }); }

// ---------- Adaptador ----------
const responses = {
  'luna://com.palm.connectionmanager/getStatus': { returnValue: true, wired: { state: 'connected', ipAddress: '192.168.0.9' }, wifi: { state: 'disconnected' } },
  'luna://com.webos.service.tv.systemproperty/getSystemInfo': { returnValue: true, UHD: 'true' },
  'luna://com.webos.service.eim/getAllInputStatus': { returnValue: true, devices: [
    { id: 'HDMI_1', connected: true, hdmiPlugIn: false, activate: false }, { id: 'HDMI_2', connected: true, hdmiPlugIn: true, activate: true }] },
  'luna://com.webos.service.eim/getCurrentInput': { returnValue: true, mainInputSourceId: 'HDMI_2' },
  'luna://com.webos.applicationManager/launch': { returnValue: true }
};
const calls = [], listeners = {}, storage = {};
function PalmServiceBridge() { }
PalmServiceBridge.prototype.call = function (uri, params) {
  calls.push([uri, JSON.parse(params)]);
  const response = responses[uri] || { returnValue: false, errorText: 'Denied' };
  setTimeout(() => this.onservicecallback(JSON.stringify(response)), 0);
};
const documentListeners = {};
const ctx = {
  PalmServiceBridge, navigator: { userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/79' }, screen: { width: 1920 }, devicePixelRatio: 2,
  localStorage: { getItem: k => storage[k] ?? null, setItem: (k, v) => { storage[k] = String(v); } },
  document: { hidden: false, addEventListener: (t, f) => { (documentListeners[t] ||= []).push(f); } },
  addEventListener: (type, fn, capture) => { (listeners[type] ||= []).push([fn, capture]); },
  close: () => calls.push(['close']),
  Promise, Error, JSON, Object, Array, Number, String, setTimeout, clearTimeout
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync('webos/webos-adapter.js', 'utf8'), ctx);
await new Promise(r => setTimeout(r, 20));

assert.equal(ctx.webapis.network.getIp(), '192.168.0.9', 'IP pela connectionmanager');
assert.equal(storage['webos-network-ip'], '192.168.0.9', 'IP lembrado para a próxima abertura');
assert.equal(ctx.webapis.productinfo.isUdPanelSupported(), true);
assert.equal(ctx.tizen.tvwindow.getSource('MAIN').number, 2, 'entrada atual pela eim');

const sources = await new Promise((ok, fail) => ctx.tizen.systeminfo.getPropertyValue('VIDEOSOURCE', ok, fail));
assert.deepEqual(JSON.parse(JSON.stringify(sources.connected.map(s => [s.type, s.number]))), [['HDMI', 2]],'só entradas com cabo, como VIDEOSOURCE.connected');

// platform.js usa exatamente estas chamadas para trocar de entrada.
vm.runInContext(readFileSync('tv/platform.js', 'utf8'), ctx);
await ctx.SPPlatform.tv.selectSource(sources.connected[0]);
await ctx.SPPlatform.tv.openViewer();
assert.deepEqual(calls.find(c => c[0] === 'luna://com.webos.applicationManager/launch')[1], { id: 'com.webos.app.hdmi2' }, 'abre o app HDMI da entrada escolhida');
assert.equal(ctx.SPPlatform.tv.appInstalled('MoonLightS.MoonlightWasm'), false, 'sem Moonlight no webOS');
ctx.SPPlatform.tv.exit();
assert.deepEqual(calls.at(-1), ['close']);
await assert.rejects(new Promise((ok, fail) => ctx.tizen.application.launch('outro.app', ok, fail)), /indisponível/);

// Sem eim nem launch points: entradas 1–4 para a pessoa escolher, sem quebrar.
delete responses['luna://com.webos.service.eim/getAllInputStatus'];
const fallback = await new Promise((ok, fail) => ctx.tizen.systeminfo.getPropertyValue('VIDEOSOURCE', ok, fail));
assert.deepEqual(JSON.parse(JSON.stringify(fallback.connected.map(s => s.number))), [1, 2, 3, 4]);

// Voltar do webOS (461) chega ao app como o Return Samsung (10009); as outras teclas passam iguais.
const [mapKey, capture] = listeners.keydown[0];
assert.equal(capture, true, 'converte na captura, antes dos ouvintes do app');
const back = new (class { get keyCode() { return 461; } get which() { return 461; } })();
mapKey(back); assert.equal(back.keyCode, 10009); assert.equal(back.which, 10009);
const arrow = new (class { get keyCode() { return 39; } })();
mapKey(arrow); assert.equal(arrow.keyCode, 39);

// Fora do webOS o adaptador não define nada (a TV Samsung e o PC seguem com o que já têm).
const plain = { navigator: { userAgent: 'Mozilla/5.0 (SMART-TV; Linux; Tizen 9.0)' }, screen: {}, localStorage: ctx.localStorage, document: ctx.document, addEventListener() { } };
plain.window = plain; vm.createContext(plain);
vm.runInContext(readFileSync('webos/webos-adapter.js', 'utf8'), plain);
assert.equal(plain.tizen, undefined); assert.equal(plain.webapis, undefined);

console.log('PASS: pacote webOS sem alterar tv/, CSS para Chromium 79, adaptador Tizen→webOS (IP, entradas, troca de HDMI, Voltar, saída) e inerte fora do webOS.');
