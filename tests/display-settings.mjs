import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
// Tela de jogo na Central: o seletor mostra a preferência salva, nunca fixa a tela que o Automático resolveu,
// e salvar outras opções reenvia o displayPath das preferências (não o valor do seletor).
const source = readFileSync('tv/hub.js', 'utf8');
const render = source.slice(source.indexOf('function renderDisplay(pc) {'), source.indexOf("$('gameDisplay').onchange"));
const nodes = {};
const node = id => nodes[id] ??= { id, textContent: '', value: '', options: [], classList: { toggle() {} },
  replaceChildren(...items) { this.options = items; }, append(item) { this.options.push(item); } };
const ctx = { $: node, option: (value, text) => ({ value, text }), setupPending: false };
vm.createContext(ctx); vm.runInContext(render, ctx);
const tv = { name: 'SAMSUNG', devicePath: 'tv-new', available: true, width: 3840, height: 2160, hz: 60 };
ctx.renderDisplay({ preferences: { displayPath: null }, screens: [tv], displayTarget: { status: 'ok', path: 'tv-new', name: 'SAMSUNG' } });
assert.equal(node('gameDisplay').value, '', 'Automático resolvido continua Automático no seletor');
ctx.renderDisplay({ preferences: { displayPath: 'tv-old' }, screens: [], displayTarget: { status: 'off', note: 'A TV está desligada.', path: null, name: 'SAMSUNG' } });
assert.equal(node('gameDisplay').value, 'tv-old', 'tela salva indisponível permanece como valor salvo');
assert.ok(node('gameDisplay').options.some(o => o.value === 'tv-old' && /indisponível/.test(o.text)));
assert.match(node('displayStatus').textContent, /TV está desligada/);
const submit = source.slice(source.indexOf("$('pcSettings').onsubmit"), source.indexOf('async function start()'));
assert.ok(submit.includes('displayPath: pcPreferences.displayPath || null') && !submit.includes("$('gameDisplay')"), 'salvar outras opções não reenvia nem fixa a tela do seletor');
// Falha ao gravar a tela escolhida: o seletor volta ao que está gravado (relê o PC) e, sem resposta do PC, ao valor já conhecido.
const change = source.slice(source.indexOf("$('gameDisplay').onchange = async"), source.indexOf("$('displayDetect').onclick"));
async function choose({ fail, systemFails, working }) {
  const calls = []; const picker = { id: 'gameDisplay', value: 'tv-new' };
  const context = { $: id => id === 'gameDisplay' ? picker : { id }, pcPreferences: { displayPath: 'tv-old' }, notice() {},
    api: async (path, body) => { calls.push(['api', body.displayPath]); if (fail) throw Error('recusado'); },
    system: async () => { calls.push(['system']); if (systemFails) throw Error('sem resposta'); },
    run: async action => { if (working) return; try { await action(); } catch (_) { } } };
  vm.createContext(context); vm.runInContext(change, context);
  await picker.onchange(); return { picker, calls };
}
let result = await choose({ fail: true });
assert.deepEqual(result.calls, [['api', 'tv-new'], ['system']], 'falha do POST relê o estado do PC');
result = await choose({ fail: true, systemFails: true }); assert.equal(result.picker.value, 'tv-old', 'sem resposta do PC o seletor volta ao valor conhecido');
result = await choose({ working: true }); assert.deepEqual(result.calls, [['system']], 'operação em andamento também desfaz a escolha na tela');
result = await choose({}); assert.deepEqual(result.calls, [['api', 'tv-new'], ['system']], 'sucesso relê uma vez só');
assert.equal(source.split('#displayPanel select,#displayPanel button').length - 1, 2, 'painel de tela fica desabilitado durante a captura de atalho (início e fim)');
console.log('PASS: seletor de tela mostra a preferência salva e salvar outras opções não fixa displayPath.');
