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
console.log('PASS: seletor de tela mostra a preferência salva e salvar outras opções não fixa displayPath.');
