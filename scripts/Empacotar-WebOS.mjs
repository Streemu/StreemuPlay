// Empacota a interface de tv/ como app LG webOS (.ipk), sem alterar tv/.
// Uso: node scripts/Empacotar-WebOS.mjs [--stage-only] [--out <pasta>]
// Requer a CLI oficial da LG no PATH (npm install -g @webos-tools/cli) para gerar o .ipk.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const stageOnly = args.includes('--stage-only');
const outIndex = args.indexOf('--out');
const outDir = resolve(outIndex >= 0 ? args[outIndex + 1] : join(root, 'outputs'));
const stage = join(outDir, 'webos-staging');

// Mesma lista do pacote Tizen (scripts/Empacotar-TV.ps1), sem config.xml.
// stream-engine fica fora: Ã© o Moonlight para o player WASM da Samsung e nÃ£o roda no webOS.
const files = ['brand.js', 'storage-migration.js', 'icon.png', 'marca.png', 'pairing.js', 'index.html', 'style.css', 'controller-art.css', 'notices.js',
  'diagnostics.js', 'app.js', 'platform.js', 'presentation.js', 'crypto.js', 'stream.js', 'stream-policy.js', 'controller-art.js', 'first-run.js', 'advanced.js'];

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const name of files) cpSync(join(root, 'tv', name), join(stage, name));
cpSync(join(root, 'tv', 'assets'), join(stage, 'assets'), { recursive: true });
for (const name of ['LICENSE', 'THIRD_PARTY.md']) cpSync(join(root, name), join(stage, name));
for (const name of ['webos-adapter.js', 'flex-gap.js', 'webos.css']) cpSync(join(root, 'webos', name), join(stage, name));

// ---------- CSS: compatibilidade com Chromium 79 (webOS 6.x) ----------
// 1) `:focus-visible` (Chromium 86) invalida a regra inteira em navegadores antigos, levando junto
//    `.controller-focused`, o destaque do controle remoto. Cada seletor com ele vira uma regra prÃ³pria.
// 2) `inset` (Chromium 87) vira top/right/bottom/left com os mesmos valores.
function splitTopLevel(text, separator) {
  const parts = []; let depth = 0, quote = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === separator && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}
function expandInset(declarations) {
  return splitTopLevel(declarations, ';').map(decl => {
    const m = /^(\s*)inset\s*:\s*(.+?)\s*$/s.exec(decl);
    if (!m) return decl;
    let important = '', value = m[2];
    if (/!important$/i.test(value)) { important = ' !important'; value = value.replace(/\s*!important$/i, ''); }
    const v = splitTopLevel(value.replace(/\s+/g, ' ').trim(), ' ').filter(Boolean);
    const [top, right = top, bottom = top, left = right] = v;
    return `${m[1]}top:${top}${important};right:${right}${important};bottom:${bottom}${important};left:${left}${important}`;
  }).join(';');
}
function block(css, from) { // devolve o Ã­ndice do '}' que fecha o bloco aberto em `from`
  let depth = 0, quote = null;
  for (let i = from; i < css.length; i++) {
    const c = css[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '/' && css[i + 1] === '*') { i = css.indexOf('*/', i + 2) + 1; if (i === 0) return css.length; }
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return css.length;
}
function transformCss(css) {
  let out = '', i = 0;
  while (i < css.length) {
    if (css.startsWith('/*', i)) { const end = css.indexOf('*/', i + 2); const stop = end < 0 ? css.length : end + 2; out += css.slice(i, stop); i = stop; continue; }
    const open = css.indexOf('{', i), semi = css.indexOf(';', i);
    if (open < 0) { out += css.slice(i); break; }
    if (css[i] === '@' && semi >= 0 && semi < open) { out += css.slice(i, semi + 1); i = semi + 1; continue; } // @import/@charset
    const prelude = css.slice(i, open), close = block(css, open), body = css.slice(open + 1, close);
    const head = prelude.trim();
    if (head.startsWith('@')) {
      out += prelude + '{' + (/^@(media|supports|document|layer)\b/.test(head) ? transformCss(body) : body) + '}';
    } else {
      const decls = expandInset(body);
      const selectors = splitTopLevel(prelude, ',');
      const plain = selectors.filter(s => !s.includes(':focus-visible'));
      const modern = selectors.filter(s => s.includes(':focus-visible'));
      if (plain.length) out += plain.join(',') + '{' + decls + '}';
      for (const s of modern) out += s.trim() + '{' + decls + '}';
      if (!plain.length && !modern.length) out += prelude + '{' + decls + '}';
    }
    i = close + 1;
  }
  return out;
}
for (const name of ['style.css', 'controller-art.css']) {
  const path = join(stage, name), before = readFileSync(path, 'utf8'), after = transformCss(before);
  if (/(^|[;{\s])inset\s*:/.test(after)) throw new Error(`inset restante em ${name}`);
  writeFileSync(path, after);
}

// ---------- index.html: adaptador no lugar das Web APIs Samsung ----------
const indexPath = join(stage, 'index.html');
let html = readFileSync(indexPath, 'utf8');
const samsung = '<script src="$WEBAPIS/webapis/webapis.js"></script>';
if (!html.includes(samsung)) throw new Error('index.html mudou: referÃªncia Ã s Web APIs Samsung nÃ£o encontrada.');
html = html.replace(samsung, '<script src="webos-adapter.js"></script>');
html = html.replace('</body>', '<script src="flex-gap.js"></script></body>');
if (!html.includes('</head>')) throw new Error('index.html mudou: </head> nÃ£o encontrado.');
html = html.replace('</head>', '<link rel="stylesheet" href="webos.css"></head>');
writeFileSync(indexPath, html);

// ---------- appinfo.json ----------
const config = readFileSync(join(root, 'tv', 'config.xml'), 'utf8');
const version = /<widget[^>]*\sversion="(\d+\.\d+\.\d+)"/.exec(config)?.[1];
if (!version) throw new Error('VersÃ£o nÃ£o encontrada em tv/config.xml.');
const appinfo = {
  id: 'com.streemu.play',
  version,
  vendor: 'Streemu',
  type: 'web',
  main: 'index.html',
  title: 'Streemu Play',
  icon: 'icon.png',
  largeIcon: 'icon.png',
  bgColor: '#0b0f17',
  resolution: '1920x1080',
  disableBackHistoryAPI: true
};
writeFileSync(join(stage, 'appinfo.json'), JSON.stringify(appinfo, null, 2) + '\n');

console.log(`Staging webOS: ${stage}`);
if (stageOnly) process.exit(0);
// No Windows a CLI Ã© um .cmd, que o Node sÃ³ executa via shell: caminhos entre aspas.
const windows = process.platform === 'win32', quote = p => windows ? `"${p}"` : p;
execFileSync(windows ? 'ares-package.cmd' : 'ares-package', ['--no-minify', quote(stage), '-o', quote(outDir)], { stdio: 'inherit', shell: windows });
const ipk = join(outDir, `${appinfo.id}_${version}_all.ipk`);
if (!existsSync(ipk)) throw new Error('ares-package nÃ£o gerou ' + ipk);
console.log(`Pacote webOS: ${ipk}`);
