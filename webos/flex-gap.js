/* Espaçamento `gap` em contêineres flex para navegadores sem suporte (Chromium < 84,
   como o da webOS TV 6.x). A interface usa `gap` em dezenas de linhas flex; sem isto
   botões, dicas e barras ficariam encostados. Só é ativado quando o navegador não
   aplica `gap` em flex. Reproduz o mesmo resultado com margens nos itens:
   - sem quebra de linha: margem no início do eixo principal de cada item após o primeiro;
   - com quebra de linha: margem em todos os itens e margem negativa equivalente no contêiner
     (as quebras ficam iguais às do `gap` real); a distância entre linhas é margem nos itens
     a partir da segunda linha. */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || !root.getComputedStyle) return;

  function supported() {
    var box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
    box.appendChild(document.createElement('div')); box.appendChild(document.createElement('div'));
    document.documentElement.appendChild(box);
    var ok = box.scrollHeight === 1;
    box.parentNode.removeChild(box);
    return ok;
  }

  var selectors = [];
  function collectSelectors() {
    var found = [];
    function walk(rules) {
      for (var i = 0; i < rules.length; i++) {
        var rule = rules[i];
        if (rule.cssRules && !rule.selectorText) { try { walk(rule.cssRules); } catch (_) { } continue; }
        if (!rule.style || !rule.selectorText) continue;
        if (rule.style.getPropertyValue('row-gap') || rule.style.getPropertyValue('column-gap') || rule.style.getPropertyValue('gap')) {
          found.push(rule.selectorText);
        }
      }
    }
    for (var s = 0; s < document.styleSheets.length; s++) { try { walk(document.styleSheets[s].cssRules); } catch (_) { } }
    // Pseudo-elementos/pseudoclasses dinâmicas não selecionam contêineres reais.
    selectors = found.join(',').split(/,(?![^(]*\))/).map(function (x) { return x.trim(); })
      .filter(function (x) { return x && !/::?(before|after|placeholder|hover|focus|active)/.test(x); });
  }

  var touched = []; // { el, prop, original, priority }
  function remember(el, prop) {
    for (var i = 0; i < touched.length; i++) if (touched[i].el === el && touched[i].prop === prop) return;
    touched.push({ el: el, prop: prop, original: el.style.getPropertyValue(prop), priority: el.style.getPropertyPriority(prop) });
  }
  function restoreAll() {
    touched.forEach(function (t) {
      if (t.original) t.el.style.setProperty(t.prop, t.original, t.priority); else t.el.style.removeProperty(t.prop);
    });
    touched = [];
  }
  function isAuto(el, prop) {
    try { return el.computedStyleMap && String(el.computedStyleMap().get(prop)) === 'auto'; } catch (_) { return false; }
  }
  function px(value) { var n = parseFloat(value); return isFinite(n) ? n : 0; }
  function inFlow(child) {
    var cs = getComputedStyle(child);
    return cs.display !== 'none' && cs.position !== 'absolute' && cs.position !== 'fixed';
  }

  var active = false, scheduled = false, applying = false;
  function apply() {
    scheduled = false; applying = true;
    try {
      restoreAll();
      var containers = [];
      selectors.forEach(function (sel) {
        var list; try { list = document.querySelectorAll(sel); } catch (_) { return; }
        for (var i = 0; i < list.length; i++) if (containers.indexOf(list[i]) < 0) containers.push(list[i]);
      });
      var writes = [];
      containers.forEach(function (box) {
        var cs = getComputedStyle(box);
        if (!/flex/.test(cs.display)) return;
        var rowGap = px(cs.rowGap), colGap = px(cs.columnGap);
        if (!rowGap && !colGap) return;
        var column = /column/.test(cs.flexDirection), reverse = /reverse/.test(cs.flexDirection), wrap = cs.flexWrap !== 'nowrap';
        var items = Array.prototype.filter.call(box.children, inFlow);
        var texts = Array.prototype.filter.call(box.childNodes, function (n) { return n.nodeType === 3 && /\S/.test(n.nodeValue); }).length;
        if (items.length + texts < 2) return;
        var mainGap = column ? rowGap : colGap, crossGap = column ? colGap : rowGap;
        var mainProp = column ? (reverse ? 'margin-bottom' : 'margin-top') : (reverse ? 'margin-right' : 'margin-left');
        if (wrap && !column && mainGap && !isAuto(box, mainProp)) {
          // Quebra idêntica ao gap real: todos os itens com margem, contêiner recuado.
          items.forEach(function (item) { if (!isAuto(item, mainProp)) writes.push([item, mainProp, px(getComputedStyle(item)[toCamel(mainProp)]) + mainGap]); });
          writes.push([box, mainProp, px(cs[toCamel(mainProp)]) - mainGap]);
        } else if (mainGap) {
          // Texto solto também é item flex: o espaço vai na margem do elemento vizinho.
          var endProp = column ? (reverse ? 'margin-top' : 'margin-bottom') : (reverse ? 'margin-left' : 'margin-right');
          var flow = Array.prototype.filter.call(box.childNodes, function (node) {
            return node.nodeType === 1 ? inFlow(node) : node.nodeType === 3 && /\S/.test(node.nodeValue);
          });
          for (var k = 1; k < flow.length; k++) {
            var item = flow[k], before = flow[k - 1];
            if (item.nodeType === 1) { if (!isAuto(item, mainProp)) writes.push([item, mainProp, px(getComputedStyle(item)[toCamel(mainProp)]) + mainGap]); }
            else if (before.nodeType === 1 && !isAuto(before, endProp)) writes.push([before, endProp, px(getComputedStyle(before)[toCamel(endProp)]) + mainGap]);
          }
        }
        if (wrap && crossGap) writes.push({ lines: items, column: column, gap: crossGap });
      });
      // Escreve tudo de uma vez (uma única reorganização), depois mede as linhas.
      var lineJobs = [];
      writes.forEach(function (w) {
        if (w.lines) { lineJobs.push(w); return; }
        remember(w[0], w[1]); w[0].style.setProperty(w[1], w[2] + 'px');
      });
      lineJobs.forEach(function (job) {
        var prop = job.column ? 'margin-left' : 'margin-top', previous = null, starts = [];
        job.lines.forEach(function (item) {
          var r = item.getBoundingClientRect();
          var pos = job.column ? r.left : r.top;
          if (previous !== null && pos > previous + 1) starts.push(true); else starts.push(false);
          if (previous === null || pos > previous + 1) previous = pos;
        });
        var line = 0, bases = job.lines.map(function (item) { return px(getComputedStyle(item)[toCamel(prop)]); });
        job.lines.forEach(function (item, i) {
          if (starts[i]) line++;
          if (line > 0 && !isAuto(item, prop)) { remember(item, prop); item.style.setProperty(prop, (bases[i] + job.gap) + 'px'); }
        });
      });
    } finally { applying = false; }
  }
  function toCamel(prop) { return prop.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); }); }
  function schedule() { if (!active || scheduled) return; scheduled = true; (root.requestAnimationFrame || setTimeout)(apply); }

  function start() {
    if (supported()) return;
    collectSelectors();
    if (!selectors.length) return;
    active = true;
    apply();
    new MutationObserver(function () { if (!applying) schedule(); })
      .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    root.addEventListener('resize', schedule);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  // Fontes e imagens mudam larguras depois do carregamento.
  root.addEventListener('load', schedule);
}(window));
