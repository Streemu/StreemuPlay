/* Adaptador LG webOS: oferece ao app da TV (tv/) os mesmos pontos de plataforma
   que ele usa no Tizen (tizen.* e webapis.*), implementados com os serviços Luna
   do webOS. Nenhum arquivo de tv/ é alterado; este arquivo entra no lugar de
   $WEBAPIS/webapis/webapis.js somente no pacote webOS (scripts/Empacotar-WebOS.mjs).
   Fica inerte fora do webOS. */
(function (root) {
  'use strict';
  var webOS = typeof root.PalmServiceBridge !== 'undefined' || /Web0S|webOS/i.test(root.navigator && navigator.userAgent || '');
  if (!webOS || typeof root.tizen !== 'undefined') return;

  var bridges = [];
  function luna(uri, params) {
    return new Promise(function (resolve, reject) {
      var bridge;
      try { bridge = new root.PalmServiceBridge(); } catch (e) { reject(e); return; }
      var timer = setTimeout(function () { done(); reject(Error('Serviço da TV não respondeu: ' + uri)); }, 5000);
      function done() { clearTimeout(timer); var i = bridges.indexOf(bridge); if (i >= 0) bridges.splice(i, 1); }
      bridges.push(bridge); // mantém a ponte viva até a resposta
      bridge.onservicecallback = function (raw) {
        done();
        var result; try { result = JSON.parse(raw); } catch (_) { result = { returnValue: false, errorText: String(raw) }; }
        if (result.returnValue === false) reject(Object.assign(Error(result.errorText || 'Falha no serviço da TV.'), { name: 'WebOSServiceError', detail: result }));
        else resolve(result);
      };
      try { bridge.call(uri, JSON.stringify(params || {})); } catch (e) { done(); reject(e); }
    });
  }

  /* ---------- Rede ---------- */
  var ip = '';
  try { ip = localStorage.getItem('webos-network-ip') || ''; } catch (_) { }
  function readIp() {
    return luna('luna://com.palm.connectionmanager/getStatus', {}).then(function (status) {
      var wired = status.wired || {}, wifi = status.wifi || {};
      var next = wired.state === 'connected' && wired.ipAddress ? wired.ipAddress : wifi.state === 'connected' && wifi.ipAddress ? wifi.ipAddress : '';
      if (next && next !== ip) { ip = next; try { localStorage.setItem('webos-network-ip', ip); } catch (_) { } }
      // A primeira tela pode ter sido desenhada antes do IP: deixa a busca automática acontecer.
      if (ip && typeof root.syncSetupLook === 'function') { try { root.syncSetupLook(); } catch (_) { } }
      return ip;
    }).catch(function () { return ip; });
  }

  /* ---------- Painel 4K ---------- */
  var uhd = (screen.width * (root.devicePixelRatio || 1)) >= 3840;
  luna('luna://com.webos.service.tv.systemproperty/getSystemInfo', { keys: ['UHD'] })
    .then(function (info) { if (info.UHD !== undefined) uhd = info.UHD === true || info.UHD === 'true'; }).catch(function () { });

  /* ---------- Entradas HDMI ---------- */
  // webOS identifica as entradas como HDMI_1… e as abre pelos apps com.webos.app.hdmiN.
  var selected = null, current = { type: 'TV', number: 0 }, fallbackPorts = [1, 2, 3, 4];
  function hdmiNumber(text) { var m = /hdmi[_\s-]?(\d+)/i.exec(String(text || '')); return m ? Number(m[1]) : 0; }
  function source(number) { return { type: 'HDMI', number: number, name: 'HDMI' + number, signal: true, connected: true }; }
  function listSources() {
    return luna('luna://com.webos.service.eim/getAllInputStatus', {}).then(function (result) {
      var devices = result.devices || result.inputSourceList || [];
      // Como VIDEOSOURCE.connected no Tizen: só entradas com cabo detectado (hdmiPlugIn) ou em uso.
      if (!devices.length) throw Error('Lista de entradas vazia.');
      return devices.filter(function (d) {
        if (!hdmiNumber(d.id || d.appId)) return false;
        if (d.hdmiPlugIn !== undefined) return d.hdmiPlugIn === true || d.activate === true;
        return d.connected !== false;
      }).map(function (d) { return hdmiNumber(d.id || d.appId); });
    }).catch(function () {
      return luna('luna://com.webos.applicationManager/listLaunchPoints', {}).then(function (result) {
        var ports = (result.launchPoints || []).map(function (p) { return /^com\.webos\.app\.hdmi\d+$/.test(p.id) ? hdmiNumber(p.id) : 0; }).filter(Boolean);
        if (!ports.length) throw Error('Sem entradas HDMI.');
        return ports;
      });
    }).catch(function () { return fallbackPorts.slice(); }).then(function (ports) {
      return ports.sort(function (a, b) { return a - b; }).map(source);
    });
  }
  function readCurrentInput() {
    return luna('luna://com.webos.service.eim/getCurrentInput', {}).then(function (result) {
      var n = hdmiNumber(result.mainInputSourceId || result.inputSourceId || result.id || result.appId);
      if (n) current = source(n);
    }).catch(function () { });
  }

  function launchHdmi(number) {
    return luna('luna://com.webos.applicationManager/launch', { id: 'com.webos.app.hdmi' + number });
  }

  /* Jogo ao fundo: no Tizen a janela HDMI fica atrás da página (tvwindow BEHIND). No webOS a
     mesma imagem vem de um <video> com a entrada externa, posto atrás de todo o conteúdo; a
     página já fica transparente com html.live-game, como no Tizen. */
  var live = null; // { number, video, ready, waiting: [[ok, fail]] }
  function stopLive() {
    if (!live) return;
    var video = live.video; live = null;
    try { video.pause(); } catch (_) { }
    while (video.firstChild) video.removeChild(video.firstChild);
    try { video.removeAttribute('src'); video.load(); } catch (_) { }
    if (video.parentNode) video.parentNode.removeChild(video);
  }
  function startLive(number, ok, fail) {
    if (live && live.number === number) {
      if (live.ready) later(ok); else live.waiting.push([ok, fail]);
      return;
    }
    stopLive();
    var video = document.createElement('video'), src = document.createElement('source');
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;z-index:-1;pointer-events:none;object-fit:cover';
    video.autoplay = true;
    src.type = 'service/webos-external'; src.src = 'ext://hdmi:' + number;
    video.appendChild(src);
    var entry = live = { number: number, video: video, ready: false, waiting: [[ok, fail]] };
    function settle(success, error) {
      if (live !== entry || entry.ready) return;
      clearTimeout(timer);
      var waiting = entry.waiting; entry.waiting = [];
      if (success) { entry.ready = true; waiting.forEach(function (w) { later(w[0]); }); }
      else { stopLive(); waiting.forEach(function (w) { later(w[1], error); }); }
    }
    var timer = setTimeout(function () { settle(false, Error('A entrada HDMI não abriu ao fundo.')); }, 8000);
    video.addEventListener('playing', function () { settle(true); });
    video.addEventListener('error', function () { settle(false, Error('A TV recusou a entrada HDMI ao fundo.')); });
    document.body.insertBefore(video, document.body.firstChild);
  }
  // App em segundo plano (viewer HDMI na frente) não segura a entrada.
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopLive(); });

  function later(fn) { var args = Array.prototype.slice.call(arguments, 1); setTimeout(function () { if (fn) fn.apply(null, args); }, 0); }

  root.webapis = {
    network: { getIp: function () { return ip; } },
    productinfo: { isUdPanelSupported: function () { return uhd; } }
  };
  root.tizen = {
    systeminfo: {
      getPropertyValue: function (name, ok, fail) {
        if (name !== 'VIDEOSOURCE') { later(fail, Error('Propriedade indisponível no webOS: ' + name)); return; }
        listSources().then(function (list) { if (ok) ok({ connected: list }); }, function (e) { if (fail) fail(e); });
      }
    },
    tvwindow: {
      getSource: function () { return current; },
      setSource: function (src, ok, fail) {
        var n = src && Number(src.number);
        if (!n) { later(fail, Error('Entrada inválida.')); return; }
        selected = n; current = source(n); later(ok, src);
      },
      show: function (ok, fail) {
        var n = current.type === 'HDMI' ? current.number : selected;
        if (!n || document.hidden) { later(fail, Error('Nenhuma entrada HDMI para mostrar ao fundo.')); return; }
        startLive(n, ok, fail);
      },
      hide: function (ok) { stopLive(); later(ok); }
    },
    application: {
      launch: function (id, ok, fail) {
        if (id !== 'org.tizen.tv-viewer') { later(fail, Error('Aplicativo indisponível no webOS: ' + id)); return; }
        var n = selected || (current.type === 'HDMI' ? current.number : 0);
        if (!n) { later(fail, Error('Nenhuma entrada HDMI escolhida.')); return; }
        current = source(n);
        stopLive(); // o app HDMI da TV assume a entrada
        launchHdmi(n).then(function () { if (ok) ok(); }, function (e) { if (fail) fail(e); });
      },
      getAppInfo: function (id) { throw Object.assign(Error('Aplicativo não instalado: ' + id), { name: 'NotFoundError' }); },
      getCurrentApplication: function () {
        return { exit: function () { try { root.close(); } catch (_) { } } };
      }
    }
  };

  /* ---------- Controle remoto ---------- */
  // Voltar do webOS (461) é o mesmo papel do Return Samsung (10009) no app.
  var BACK_WEBOS = 461, BACK_TIZEN = 10009;
  function mapKey(event) {
    if (event.keyCode !== BACK_WEBOS) return;
    try {
      Object.defineProperty(event, 'keyCode', { get: function () { return BACK_TIZEN; } });
      Object.defineProperty(event, 'which', { get: function () { return BACK_TIZEN; } });
    } catch (_) { }
  }
  root.addEventListener('keydown', mapKey, true);
  root.addEventListener('keyup', mapKey, true);

  readIp(); readCurrentInput();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { readIp(); readCurrentInput(); } });
}(window));
