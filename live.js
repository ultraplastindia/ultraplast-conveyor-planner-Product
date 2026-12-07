/*
 * live.js - PHONE CONTROL (live link between a PC and a phone, by QR code)
 * ---------------------------------------------------------------------------
 * PC: press "Phone control (QR)". A session is created on the Ultraplast Planner API and a QR code is shown.
 * Phone: scan the QR code. The planner opens with the same conveyor; every change on either device (dimensions,
 * angles, segments, movable position, loading truck ...) appears on the other within about a second.
 * What is shared: only the planner inputs of that one conveyor. NOT shared: contact details, results, prices.
 * The session id in the link is random and unguessable; the session ends after 12 hours without changes, when you press
 * Stop, or when you start a new project (a new project gets a new QR code). Nothing is kept in localStorage.
 * Needs the backend (UCP_CONFIG.auth.endpoint) - the same service used for login.
 */
(function () {
  'use strict';
  var CFG = (window.UCP_CONFIG && window.UCP_CONFIG.auth) || {}, HAS = !!String(CFG.endpoint || '').trim() && CFG.enabled !== false;
  var POLL_MS = 1000, IDLE_MS = 1800;                    // poll every second; wait this long after the user's last keystroke before applying remote changes
  var sid = '', mode = 'off', lastV = 0, lastSig = '', lastInput = 0, timer = null, busy = false, fails = 0, state = 'off', modalOpen = false, me = rnd(10);
  function rnd(n) { var a = 'abcdefghijklmnopqrstuvwxyz0123456789', s = ''; try { var u = new Uint8Array(n); crypto.getRandomValues(u); for (var i = 0; i < n; i++) s += a[u[i] % a.length]; } catch (e) { for (var j = 0; j < n; j++) s += a[Math.floor(Math.random() * a.length)]; } return s; }
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hook() { return window.UCPLiveHook; }
  function api(method, path, body) { return window.UCPAuth && window.UCPAuth.api ? window.UCPAuth.api(method, path, body) : Promise.resolve({ ok: false, status: 0, body: { error: 'Login service not loaded.' } }); }
  function snap() { var h = hook(); return h && h.ready ? h.snapshot() : null; }
  function sigOf(p) { return JSON.stringify(p); }
  function linkUrl() { var l = window.location; return l.origin + l.pathname + '?live=' + sid; }
  function toast(m) { var t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, 3500); }

  /* ---------------------------------------------------------------- sync loop */
  function userBusy() { return Date.now() - lastInput < IDLE_MS; }
  function tick() {
    if (busy || !sid || state === 'ended') return; if (document.hidden && mode === 'phone') return;
    var p = snap(); if (!p) return; busy = true;
    var sg = sigOf(p), job;
    if (sg !== lastSig) {                                // something changed on this device: send it
      job = api('POST', '/live/push', { id: sid, src: me, state: p }).then(function (r) {
        if (r.ok) { lastV = r.body.v; lastSig = sg; fails = 0; setState('on'); } else fail(r);
      });
    } else {                                             // nothing local: ask for remote changes
      job = api('GET', '/live/get', { id: sid, since: lastV }).then(function (r) {
        if (!r.ok) { fail(r); return; }
        fails = 0; setState('on');
        if (!r.body.changed) return;
        if (userBusy()) return;                          // the person is typing here: apply on a later tick
        lastV = r.body.v;
        if (r.body.src !== me && r.body.state) { hook().apply(r.body.state, false); lastSig = sigOf(snap() || p); }
      });
    }
    job.then(function () { busy = false; }, function () { busy = false; });
  }
  function fail(r) {
    if (r.status === 404) { end('This phone-control session has ended.'); return; }
    fails++; setState(fails > 2 ? 'retry' : 'on');
  }
  function startLoop() { clearInterval(timer); timer = setInterval(tick, POLL_MS); }
  function stopLoop() { clearInterval(timer); timer = null; }
  function end(msg) { stopLoop(); state = 'ended'; setState('ended', msg); }

  /* ---------------------------------------------------------------- PC side */
  function start() {
    if (!HAS) { setState('nobackend'); return Promise.resolve(); }
    var p = snap(); if (!p) return Promise.resolve();
    setState('starting');
    return api('POST', '/live/create', { state: p }).then(function (r) {
      if (!r.ok) { setState(r.status === 401 ? 'login' : 'error', r.body && r.body.error); return; }
      sid = r.body.id; lastV = r.body.v; lastSig = sigOf(p); mode = 'pc'; fails = 0; state = 'on'; startLoop(); setState('on');
    });
  }
  function stop(silent) {
    var old = sid; stopLoop(); sid = ''; mode = 'off'; state = 'off';
    if (old) api('POST', '/live/close', { id: old });
    modalOpen = false; paint(); if (!silent) toast('Phone control stopped. The old QR code no longer works.');
  }
  /** A new project (Reset / Load JSON) while phone control is on: the old QR code stops working and a new one is made. */
  function renew() {
    if (mode !== 'pc' || !sid) return;
    var old = sid; stopLoop(); sid = ''; api('POST', '/live/close', { id: old });
    start().then(function () { if (sid) { modalOpen = true; paint(); toast('New conveyor: a new QR code was made. Scan it again on the phone.'); } });
  }

  /* ---------------------------------------------------------------- phone side */
  function join(id) {
    mode = 'phone'; sid = id; setState('joining');
    api('GET', '/live/get', { id: id, since: 0 }).then(function (r) {
      if (!r.ok || !r.body.state) { end((r.body && r.body.error) || 'This phone-control link is not valid or has ended.'); return; }
      lastV = r.body.v; hook().apply(r.body.state, true); lastSig = sigOf(snap()); state = 'on'; startLoop(); setState('on');
    });
  }

  /* ---------------------------------------------------------------- UI */
  var msg = '';
  function setState(s, m) { state = s === 'on' && state === 'ended' ? 'ended' : s; msg = m || ''; paint(); }
  function statusText() {
    return ({ on: 'Connected - changes sync both ways', retry: 'Reconnecting...', starting: 'Starting...', joining: 'Connecting...', ended: msg || 'Session ended', nobackend: 'Phone control needs the Ultraplast backend (set the login endpoint in config.js).', login: 'Please log in first, then try again.', error: msg || 'Could not start phone control.', off: '' })[state] || '';
  }
  function dot() { return '<span class="livedot ' + (state === 'on' ? 'ok' : state === 'retry' || state === 'starting' || state === 'joining' ? 'wait' : 'bad') + '"></span>'; }
  function paint() {
    var host = document.getElementById('liveHost'); if (!host) { host = document.createElement('div'); host.id = 'liveHost'; document.body.appendChild(host); host.addEventListener('click', onClick); }
    var h = '';
    if (mode === 'phone') {
      h += '<div class="livebar" role="status">' + dot() + '<span class="livetxt"><b>LIVE</b> &middot; ' + esc(state === 'on' ? 'Connected' : statusText()) + '</span>' + (state === 'ended' ? '<button type="button" class="btn sm" data-live="reload">Close</button>' : '<button type="button" class="btn ghost sm" data-live="leave">Disconnect</button>') + '</div>';
    } else if (mode === 'pc' && sid) {
      h += '<button type="button" class="livechip" data-live="open" title="Phone control is ON - click to enlarge the QR code" aria-label="Phone control is on. Open the QR code.">' + window.UCPQR.svg(linkUrl(), { level: 'M', label: 'QR code for phone control' }) + '<span>' + dot() + 'Phone control</span></button>';
    }
    if (modalOpen || (mode === 'off' && (state === 'nobackend' || state === 'login' || state === 'error' || state === 'starting'))) {
      h += '<div class="livemodal" role="dialog" aria-modal="true" aria-labelledby="liveTtl"><div class="livebox"><h3 id="liveTtl">Phone control (live)</h3>';
      if (mode === 'pc' && sid) {
        h += '<div class="liveqr">' + window.UCPQR.svg(linkUrl(), { level: 'M', label: 'QR code: scan with the phone camera' }) + '</div>' +
          '<p class="livestat">' + dot() + esc(statusText()) + '</p>' +
          '<p>Scan this QR code with the phone camera. The same conveyor opens on the phone. Change dimensions, angles, segments, the movable position or the loading truck on <b>either</b> device and the other one follows within about a second.</p>' +
          '<label class="livelink"><span>Link</span><input id="liveLink" readonly value="' + esc(linkUrl()) + '"></label><div class="livebtns"><button type="button" class="btn sm" data-live="copy">Copy link</button><button type="button" class="btn ghost sm" data-live="close">Close</button><button type="button" class="btn ghost sm danger" data-live="stop">Stop phone control</button></div>' +
          '<p class="note">Anyone with this link can change this conveyor, so share it only with people you trust. Only the conveyor inputs are shared - never contact details, results or prices. The link stops working after 12 hours without changes, when you press Stop, or when you start a new project (that gets a new QR code). Each device keeps its own 3D camera angle.</p>';
      } else {
        h += '<p class="livestat">' + dot() + esc(statusText()) + '</p><div class="livebtns"><button type="button" class="btn ghost sm" data-live="dismiss">Close</button></div>';
      }
      h += '</div></div>';
    }
    host.innerHTML = h;
    var b = document.getElementById('btnLive'); if (b) { b.classList.toggle('on', mode === 'pc' && !!sid); b.hidden = mode === 'phone'; }
    document.body.classList.toggle('live-phone', mode === 'phone');
  }
  function onClick(e) {
    var b = e.target.closest ? e.target.closest('[data-live]') : null; if (!b) return; var a = b.getAttribute('data-live');
    if (a === 'open') { modalOpen = true; paint(); }
    else if (a === 'close' || a === 'dismiss') { modalOpen = false; if (mode === 'off') state = 'off'; paint(); }
    else if (a === 'stop') stop();
    else if (a === 'copy') { var inp = $('#liveLink'); try { navigator.clipboard.writeText(linkUrl()).then(function () { toast('Link copied.'); }, function () { inp.select(); document.execCommand('copy'); toast('Link copied.'); }); } catch (x) { inp.select(); try { document.execCommand('copy'); toast('Link copied.'); } catch (y) { /* user can copy by hand */ } } }
    else if (a === 'leave') { stopLoop(); sid = ''; mode = 'off'; state = 'off'; paint(); try { history.replaceState(null, '', window.location.pathname); } catch (x) { /* address bar only */ } toast('Disconnected from the PC. This phone now has its own copy.'); }
    else if (a === 'reload') { stopLoop(); sid = ''; mode = 'off'; state = 'off'; paint(); try { history.replaceState(null, '', window.location.pathname); } catch (x) { /* address bar only */ } }
  }
  function onHeaderBtn() {
    if (mode === 'pc' && sid) { modalOpen = true; paint(); return; }
    modalOpen = true; start().then(paint);
  }

  /* ---------------------------------------------------------------- boot */
  ['input', 'change', 'keydown', 'pointerdown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, function () { lastInput = Date.now(); }, true); });
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#btnLive')) onHeaderBtn(); });
  function boot() {
    var b = document.getElementById('btnLive'); if (b && !HAS) b.title = 'Needs the Ultraplast backend (login endpoint in config.js)';
    var m = /[?&]live=([A-Za-z0-9_-]{20,64})(?:&|$)/.exec(window.location.search);
    var tries = 0, w = setInterval(function () {
      var h = hook(); tries++;
      if (h && h.ready) { clearInterval(w); if (m && HAS) join(m[1]); }
      else if (tries > 200) clearInterval(w);
    }, 100);
  }
  window.UCPLive = { renew: renew, stop: stop, active: function () { return mode !== 'off' && !!sid; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
