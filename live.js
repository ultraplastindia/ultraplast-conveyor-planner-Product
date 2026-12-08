/*
 * live.js - LIVE PROJECT QR + PHONE MONITORING / REMOTE EDITING
 * ---------------------------------------------------------------------------
 * PC: when a conveyor is generated (results step) a project is created on the Ultraplast Planner API and a unique QR code
 *     is shown inside the results (download PNG / SVG, print, share, copy link). Two links exist per project:
 *       EDIT  link / QR  - the phone can change everything (link carries a secret edit key)
 *       VIEW  link / QR  - the phone can only watch (no key)
 * Phone: scan the QR -> the same conveyor opens (3D pinned on top, all parameters below). Changes on either device appear on the
 *     other within about a second; edits on the two devices are merged field by field, never silently overwritten.
 * Shared data: only the planner inputs of that one conveyor (never contact details, results or prices). Nothing is kept in localStorage.
 * The project link keeps working for 30 days after its last change, until Stop, or until a new project is started.
 * Needs the backend (UCP_CONFIG.auth.endpoint) - the same service used for login.
 */
(function () {
  'use strict';
  var CFG = (window.UCP_CONFIG && window.UCP_CONFIG.auth) || {}, HAS = !!String(CFG.endpoint || '').trim() && CFG.enabled !== false;
  var POLL_MS = 500, IDLE_MS = 250;
  var sid = '', key = '', canEdit = false, mode = 'off', lastV = 0, synced = null, lastSig = '', lastInput = 0, timer = null, busy = false, fails = 0, state = 'off', msg = '',
    modalOpen = false, partsOpen = false, qrKind = 'edit', qrOpen = true, autoTried = false, savedAt = null, pendingRemote = null, userStopped = false, starting = false, me = rnd(10);

  function rnd(n) { var a = 'abcdefghijklmnopqrstuvwxyz0123456789', s = ''; try { var u = new Uint8Array(n); crypto.getRandomValues(u); for (var i = 0; i < n; i++) s += a[u[i] % a.length]; } catch (e) { for (var j = 0; j < n; j++) s += a[Math.floor(Math.random() * a.length)]; } return s; }
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hook() { return window.UCPLiveHook; }
  function api(method, path, body) { return window.UCPAuth && window.UCPAuth.api ? window.UCPAuth.api(method, path, body) : Promise.resolve({ ok: false, status: 0, body: { error: 'Login service not loaded.' } }); }
  function snap() { var h = hook(); return h && h.ready ? h.snapshot() : null; }
  function sigOf(p) { return JSON.stringify(p); }
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function pid() { return 'UCP-' + String(sid).slice(0, 8).toUpperCase().replace(/[-_]/g, 'X'); }
  function base() { var l = window.location; return l.origin + l.pathname + '?live=' + sid; }
  function editUrl() { return base() + '&k=' + key; }
  function viewUrl() { return base(); }
  function curUrl() { return qrKind === 'edit' && key ? editUrl() : viewUrl(); }
  function pname() { var h = hook(); try { return (h && h.name && h.name()) || ''; } catch (e) { return ''; } }
  function toast(m) { var t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, 3800); }
  function hhmmss(d) { function z(n) { return (n < 10 ? '0' : '') + n; } return z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()); }

  /* ---------------------------------------------------------------- 3-way merge: base = last agreed state, l = this device now, r = latest on the server */
  var conflicts = 0;
  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
  function merge3(b, l, r) {
    if (sigOf(l) === sigOf(b)) return clone(r);                 // nothing changed here: take the other device's value
    if (sigOf(r) === sigOf(b)) return clone(l);                 // nothing changed there: keep mine
    if (isObj(l) && isObj(r) && isObj(b)) { var o = {}, ks = {}; [b, l, r].forEach(function (x) { Object.keys(x).forEach(function (k) { ks[k] = 1; }); }); Object.keys(ks).forEach(function (k) { var v = merge3(b[k], l[k], r[k]); if (v !== undefined) o[k] = v; }); return o; }
    if (Array.isArray(l) && Array.isArray(r) && Array.isArray(b) && l.length === b.length && r.length === b.length) return l.map(function (x, i) { return merge3(b[i], x, r[i]); });
    conflicts++; return clone(l);                                // the same field was changed on both devices: this device's value is kept (and the user is told)
  }

  /* ---------------------------------------------------------------- sync loop */
  function userBusy() { return Date.now() - lastInput < IDLE_MS; }
  function markSaved() { savedAt = new Date(); }
  function pushNow(p, sg) {
    return api('POST', '/live/push', { id: sid, key: key, src: me, base: lastV, state: p }).then(function (r) {
      if (r.ok) { lastV = r.body.v; synced = clone(p); lastSig = sg; fails = 0; markSaved(); setState('on'); }
      else if (r.status === 409 && r.body && r.body.conflict) { pendingRemote = { v: r.body.v, state: r.body.state }; }
      else if (r.status === 403) { canEdit = false; setState('on'); toast('This link is view-only.'); }
      else fail(r);
    });
  }
  function resolveConflict() {
    var rem = pendingRemote; pendingRemote = null; if (!rem || !rem.state) return;
    conflicts = 0; var loc = snap(), merged = merge3(synced || rem.state, loc, rem.state);
    hook().apply(merged, false); lastV = rem.v; synced = clone(rem.state); lastSig = sigOf(synced);   // the merged state differs from the server copy, so the next tick saves it on top of the latest version
    toast(conflicts ? 'Both devices changed the same value: your value was kept. Other changes were merged.' : 'Changes from the other device were merged with yours.');
  }
  function tick() {
    if (busy || !sid || state === 'ended') return; if (document.hidden && mode === 'phone') return;
    var p = snap(); if (!p) return;
    if (pendingRemote) { if (userBusy()) return; busy = true; try { resolveConflict(); } catch (e) { /* ignored */ } busy = false; return; }
    busy = true; var sg = sigOf(p), job;
    if (mode === 'phone' && !canEdit && synced && sg !== lastSig && !userBusy()) { try { hook().apply(synced, false); lastSig = sigOf(snap() || p); } catch (e) { /* ignored */ } busy = false; return; }   // view-only: local edits are not kept
    if (sg !== lastSig && canEdit) { job = pushNow(p, sg); }
    else {
      job = api('GET', '/live/get', { id: sid, k: key, since: lastV }).then(function (r) {
        if (!r.ok) { fail(r); return; }
        fails = 0; if (state !== 'on') setState('on'); canEdit = !!r.body.canEdit && !!key;
        if (!r.body.changed) return;
        if (userBusy()) return;                          // the person is typing here: apply on a later tick
        lastV = r.body.v;
        if (r.body.state && r.body.src !== me) { hook().apply(r.body.state, false); synced = clone(snap() || p); lastSig = sigOf(synced); }
        else { synced = clone(r.body.state || p); }
        if (r.body.savedAt) savedAt = new Date(r.body.savedAt);
        paintStatus();
      });
    }
    job.then(function () { busy = false; }, function () { busy = false; });
  }
  function fail(r) {
    if (r.status === 404) { end('This conveyor project link has ended or is not valid.'); return; }
    fails++; setState(fails > 2 ? 'retry' : 'on', fails > 2 ? ('Not saving - ' + (r && r.status ? 'server said ' + r.status + (r.body && r.body.error ? ': ' + r.body.error : '') : 'no connection') + '. Retrying...') : '');
  }
  function startLoop() { clearInterval(timer); timer = setInterval(tick, POLL_MS); }
  function stopLoop() { clearInterval(timer); timer = null; }
  function end(m) { stopLoop(); state = 'ended'; setState('ended', m); }
  function saveNow() {
    var p = snap(); if (!p || !sid || !canEdit) return; var sg = sigOf(p);
    if (sg === lastSig) { markSaved(); paintStatus(); toast('Saved. Everything is already up to date.'); return; }
    if (busy) { toast('Saving...'); return; } busy = true;
    pushNow(p, sg).then(function () { busy = false; toast(pendingRemote ? 'Merging with the other device...' : 'Saved.'); paintStatus(); }, function () { busy = false; });
  }

  /* ---------------------------------------------------------------- PC side */
  function start(silent) {
    if (!HAS) { if (!silent) setState('nobackend'); return Promise.resolve(); }
    var p = snap(); if (!p || starting) return Promise.resolve(); starting = true;
    if (!silent) setState('starting');
    return api('POST', '/live/create', { state: p }).then(function (r) {
      starting = false;
      if (!r.ok) { if (silent) { state = 'off'; msg = r.status === 401 ? 'Log in to get a QR code for this conveyor.' : (r.body && r.body.error) || 'Could not create the QR code.'; paint(); } else setState(r.status === 401 ? 'login' : 'error', r.body && r.body.error); return; }
      sid = r.body.id; key = r.body.key || ''; canEdit = !!key; lastV = r.body.v; synced = clone(p); lastSig = sigOf(p); mode = 'pc'; fails = 0; state = 'on'; msg = ''; markSaved(); startLoop(); setState('on');
    }, function () { starting = false; });
  }
  function stop(silent) {
    var old = sid, k = key; stopLoop(); sid = ''; key = ''; mode = 'off'; state = 'off'; userStopped = true; pendingRemote = null;
    if (old) api('POST', '/live/close', { id: old, key: k });
    modalOpen = false; paint(); if (!silent) toast('Phone monitoring stopped. The old QR codes no longer work.');
  }
  /** A new project (Reset / Load JSON): the old QR codes stop working; the next generated conveyor gets a new QR code. */
  function renew() {
    autoTried = false;
    if (mode !== 'pc' || !sid) { userStopped = false; return; }
    var old = sid, k = key; stopLoop(); sid = ''; key = ''; mode = 'off'; state = 'off'; pendingRemote = null; userStopped = false; modalOpen = false; api('POST', '/live/close', { id: old, key: k }); paint();
    toast('New project: the old QR codes were switched off. A new QR code is made when the conveyor is generated.');
  }
  /** Called by the app every time the results page of a generated conveyor is drawn. */

  /* A QR code is available from the first steps (not only on the results page), so the phone can follow from start to end */
  setInterval(function () {
    try {
      if (!HAS || mode !== 'off' || userStopped || starting || autoTried) return;
      var a = window.UCPApp; if (!a || !a.state) return;
      if (a.state().step < 2) return;
      autoTried = true; start(true).then(function () { if (mode === 'pc') paint(); });
    } catch (e) { }
  }, 1500);
  function generated(wrap) {
    if (mode === 'phone') return;
    if (HAS && mode === 'off' && !userStopped && !starting) { start(true).then(function () { injectCard(); }); }
    injectCard(wrap);
  }

  /* ---------------------------------------------------------------- phone side */
  function join(id, k) {
    mode = 'phone'; sid = id; key = k || ''; setState('joining');
    api('GET', '/live/get', { id: id, k: key, since: 0 }).then(function (r) {
      if (!r.ok || !r.body.state) { end((r.body && r.body.error) || 'This conveyor project link is not valid or has ended.'); return; }
      canEdit = !!r.body.canEdit && !!key; lastV = r.body.v; hook().apply(r.body.state, true); synced = clone(snap()); lastSig = sigOf(synced); if (r.body.savedAt) savedAt = new Date(r.body.savedAt); state = 'on'; startLoop(); setState('on');
    });
  }

  /* ---------------------------------------------------------------- QR actions */
  function labelSvg() {   // QR with caption, used for download and print
    var qr = window.UCPQR.svg(curUrl(), { level: 'M', label: 'QR code for conveyor project ' + pid() }), inner = qr.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    var nm = pname() || 'Conveyor project', kind = qrKind === 'edit' && key ? 'EDIT on phone' : 'VIEW only';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 520" width="400" height="520" font-family="Arial,Helvetica,sans-serif"><rect width="400" height="520" fill="#fff"/><text x="200" y="34" text-anchor="middle" font-size="20" font-weight="700" fill="#101a2b">Ultraplast Smart Conveyor Planner</text>' +
      '<svg x="30" y="52" width="340" height="340" viewBox="0 0 ' + (qr.match(/viewBox="0 0 (\d+)/) || [0, 37])[1] + ' ' + (qr.match(/viewBox="0 0 (\d+)/) || [0, 37])[1] + '" shape-rendering="crispEdges">' + inner + '</svg>' +
      '<text x="200" y="424" text-anchor="middle" font-size="19" font-weight="700" fill="#101a2b">' + esc(nm.slice(0, 40)) + '</text><text x="200" y="450" text-anchor="middle" font-size="17" fill="#333">Project ID: ' + esc(pid()) + '  |  ' + kind + '</text>' +
      '<text x="200" y="478" text-anchor="middle" font-size="13" fill="#555">Scan with the phone camera to open this conveyor in 3D</text><text x="200" y="498" text-anchor="middle" font-size="11" fill="#777">Preliminary planning link - not a quotation or a manufacturing drawing</text></svg>';
  }
  function download(name, blob) { var a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(u); a.remove(); }, 500); }
  function fname(ext) { return 'ultraplast-' + pid() + '-' + (qrKind === 'edit' && key ? 'edit' : 'view') + '.' + ext; }
  function dlSvg() { download(fname('svg'), new Blob([labelSvg()], { type: 'image/svg+xml' })); }
  function dlPng() {
    var img = new Image(), u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(labelSvg());
    img.onload = function () { var c = document.createElement('canvas'); c.width = 1200; c.height = 1560; var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); c.toBlob(function (b) { if (b) download(fname('png'), b); }, 'image/png'); };
    img.onerror = function () { dlSvg(); toast('PNG is not supported in this browser: the SVG was saved instead.'); }; img.src = u;
  }
  function printQr() {
    var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(f);
    var d = f.contentWindow.document; d.open(); d.write('<!doctype html><title>QR ' + esc(pid()) + '</title><style>@page{margin:12mm}body{margin:0;text-align:center}svg{width:120mm;height:auto}</style>' + labelSvg()); d.close();
    setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('Printing is not available here: download the PNG and print it.'); } setTimeout(function () { f.remove(); }, 4000); }, 300);
  }
  function copyLink() { var u = curUrl(); try { navigator.clipboard.writeText(u).then(function () { toast('Link copied.'); }, function () { legacyCopy(u); }); } catch (e) { legacyCopy(u); } }
  function legacyCopy(u) { var i = $('#liveLink'); if (!i) { toast('Copy the link from the box.'); return; } i.value = u; i.select(); try { document.execCommand('copy'); toast('Link copied.'); } catch (e) { toast('Copy the link from the box.'); } }
  function share() { var u = curUrl(), t = 'Ultraplast conveyor ' + pid() + (pname() ? ' - ' + pname() : ''); if (navigator.share) navigator.share({ title: t, text: 'Open this conveyor in 3D' + (qrKind === 'edit' && key ? ' (you can edit it)' : ' (view only)'), url: u }).catch(function () { /* cancelled */ }); else copyLink(); }

  /* ---------------------------------------------------------------- UI */
  /* PC: keep the 3D conveyor pinned at the top of the screen while the phone edits */
  var dockOn = false;
  function dockPc() {
    var want = mode === 'pc' && !!sid && state !== 'off' && !!document.getElementById('simCard');
    var top = document.querySelector('.top'); if (top) document.body.style.setProperty('--hdr', top.offsetHeight + 'px');
    if (want !== dockOn) { dockOn = want; document.body.classList.toggle('live-dock', want); try { window.dispatchEvent(new Event('resize')); } catch (e) { } }
  }
  window.addEventListener('scroll', function () { }, { passive: true });
  function setState(s, m) { state = s === 'on' && state === 'ended' ? 'ended' : s; msg = m || ''; paint(); }
  function statusText() {
    var base = ({ on: canEdit ? 'Connected - changes sync both ways' : 'Connected - view only', retry: msg || 'Reconnecting...', starting: 'Starting...', joining: 'Connecting...', ended: msg || 'Project link ended', nobackend: 'Phone monitoring needs the Ultraplast backend (set the login endpoint in config.js).', login: 'Please log in first, then try again.', error: msg || 'Could not start phone monitoring.', off: msg || '' })[state] || '';
    if (state === 'on' && savedAt) base += ' - saved ' + hhmmss(savedAt);
    return base;
  }
  function dot() { return '<span class="livedot ' + (state === 'on' ? 'ok' : state === 'retry' || state === 'starting' || state === 'joining' ? 'wait' : 'bad') + '"></span>'; }
  function paintStatus() { document.querySelectorAll('.livestatus').forEach(function (e) { e.innerHTML = dot() + esc(statusText()); }); }
  function qrBlock(big) {
    return '<div class="liveqrbox' + (big ? ' big' : '') + '">' + window.UCPQR.svg(curUrl(), { level: 'M', label: 'QR code: scan with the phone camera' }) + '</div>';
  }
  function tabs() {
    return '<div class="livetabs" role="tablist"><button type="button" role="tab" class="' + (qrKind === 'edit' ? 'on' : '') + '" data-live="kedit" aria-selected="' + (qrKind === 'edit') + '">Edit on phone</button><button type="button" role="tab" class="' + (qrKind === 'view' ? 'on' : '') + '" data-live="kview" aria-selected="' + (qrKind === 'view') + '">View only</button></div>';
  }
  function actions() {
    return '<div class="livebtns"><button type="button" class="btn sm" data-live="png">Download PNG</button><button type="button" class="btn ghost sm" data-live="svg">Download SVG</button><button type="button" class="btn ghost sm" data-live="print">Print</button><button type="button" class="btn ghost sm" data-live="share">Share</button><button type="button" class="btn ghost sm" data-live="copy">Copy link</button></div>';
  }
  function explain() { return qrKind === 'edit' && key ? 'Anyone who scans this can <b>change</b> the conveyor. Share it only with people you trust.' : 'This QR code lets people <b>watch</b> the conveyor in 3D but not change it.'; }
  function cardHtml() {
    if (mode === 'pc' && sid) {
      return '<h3 class="livefold" data-live="fold" role="button" tabindex="0" aria-expanded="' + (qrOpen ? 'true' : 'false') + '"><span class="livechev">' + (qrOpen ? '&#9662;' : '&#9656;') + '</span> Phone monitoring &amp; remote editing <small>Project ID ' + esc(pid()) + (qrOpen ? '' : ' - tap to show the QR code') + '</small></h3><div class="livefoldbody"' + (qrOpen ? '' : ' hidden') + '><div class="livecardgrid">' + qrBlock(false) + '<div><p class="livestatus livestat">' + dot() + esc(statusText()) + '</p>' + tabs() +
        '<p>Scan with the phone camera: the same conveyor opens in interactive 3D (rotate, zoom, pan, animation). Change any dimension, angle or parameter on the phone or here and the other device follows within about a second. Edits made on both devices are merged, never silently overwritten.</p>' +
        '<p class="note">' + explain() + '</p>' + actions() + '<label class="livelink"><span>Link</span><input id="liveLink" readonly value="' + esc(curUrl()) + '"></label><div class="livebtns"><button type="button" class="btn ghost sm danger" data-live="stop">Stop phone monitoring</button></div></div></div>' +
        '<p class="note">Only the conveyor inputs are shared - never contact details, results or prices. The project link works for 30 days after the last change, or until you press Stop or start a new project (that gets a new QR code). Each device keeps its own 3D camera angle.</p></div>';
    }
    var why = !HAS ? 'Phone monitoring needs the Ultraplast backend (login endpoint in config.js).' : starting ? 'Creating the QR code...' : userStopped ? 'Phone monitoring is stopped for this project.' : (msg || 'A QR code is made automatically when you are logged in.');
    return '<h3>Phone monitoring &amp; remote editing</h3><p class="livestat">' + esc(why) + '</p>' + (HAS ? '<div class="livebtns"><button type="button" class="btn sm" data-live="startq">' + (userStopped ? 'Start again' : 'Create QR code') + '</button></div>' : '');
  }
  function injectCard(wrap) {
    wrap = wrap || document.getElementById('resultsBody'); if (!wrap) return;
    var c = document.getElementById('liveCard');
    if (!c) { c = document.createElement('div'); c.id = 'liveCard'; c.className = 'card livecard'; wrap.insertBefore(c, wrap.firstChild); }
    else if (c.parentNode !== wrap) wrap.insertBefore(c, wrap.firstChild);
    c.innerHTML = cardHtml(); if (!c.__bound) { c.__bound = 1; c.addEventListener('click', onClick); c.addEventListener('keydown', function (ev) { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target && ev.target.getAttribute && ev.target.getAttribute('data-live') === 'fold') { ev.preventDefault(); onClick(ev); } }); }
  }
  function partsHtml() {
    var h = hook(), rows = []; try { rows = h.components() || []; } catch (e) { rows = []; }
    return '<h3>Conveyor components</h3>' + (rows.length ? rows.map(function (g) { return '<h4>' + esc(g.title) + '</h4><ul>' + g.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>'; }).join('') : '<p>Nothing to show yet: complete the conveyor inputs first.</p>') +
      '<p class="note">Indicative planning information only. The tool does not select or size the motor, frame, rollers, drive or capacity: engineering review required.</p>';
  }
  function paint() {
    var host = document.getElementById('liveHost'); if (!host) { host = document.createElement('div'); host.id = 'liveHost'; document.body.appendChild(host); host.addEventListener('click', onClick); }
    var h = '';
    if (mode === 'phone') {
      h += '<div class="livebar" role="status">' + dot() + '<span class="livetxt livestatus-s"><b>' + (canEdit ? 'LIVE' : 'VIEW') + '</b> &middot; <span class="livestatus-t">' + esc(state === 'on' ? (canEdit ? 'Connected' : 'View only') + (savedAt ? ' - saved ' + hhmmss(savedAt) : '') : statusText()) + '</span></span>' +
        (state === 'ended' ? '<button type="button" class="btn sm" data-live="reload">Close</button>' : (canEdit ? '<button type="button" class="btn sm" data-live="save">Save</button>' : '') + '<button type="button" class="btn ghost sm" data-live="parts">Parts</button><button type="button" class="btn ghost sm" data-live="leave">Exit</button>') + '</div>';
    } else if (mode === 'pc' && sid) {
      h += '<button type="button" class="livechip" data-live="open" title="Phone monitoring is ON - click to enlarge the QR code" aria-label="Phone monitoring is on. Open the QR code.">' + window.UCPQR.svg(curUrl(), { level: 'M', label: 'QR code for phone monitoring' }) + '<span>' + dot() + esc(pid()) + '</span></button>';
    }
    if (partsOpen) h += '<div class="livemodal" role="dialog" aria-modal="true"><div class="livebox">' + partsHtml() + '<div class="livebtns"><button type="button" class="btn sm" data-live="partsx">Close</button></div></div></div>';
    else if (modalOpen || (mode === 'off' && (state === 'nobackend' || state === 'login' || state === 'error' || state === 'starting'))) {
      h += '<div class="livemodal" role="dialog" aria-modal="true" aria-labelledby="liveTtl"><div class="livebox"><h3 id="liveTtl">Phone monitoring (live)</h3>';
      if (mode === 'pc' && sid) {
        h += '<div class="liveqr">' + qrBlock(true) + '</div><p class="livestat livestatus">' + dot() + esc(statusText()) + '</p><p class="note"><b>Project ID ' + esc(pid()) + '</b></p>' + tabs() + '<p class="note">' + explain() + '</p>' + actions() +
          '<label class="livelink"><span>Link</span><input id="liveLink" readonly value="' + esc(curUrl()) + '"></label><div class="livebtns"><button type="button" class="btn ghost sm" data-live="close">Close</button><button type="button" class="btn ghost sm danger" data-live="stop">Stop phone monitoring</button></div>';
      } else h += '<p class="livestat">' + dot() + esc(statusText()) + '</p><div class="livebtns"><button type="button" class="btn ghost sm" data-live="dismiss">Close</button></div>';
      h += '</div></div>';
    }
    host.innerHTML = h;
    var b = document.getElementById('btnLive'); if (b) { b.classList.toggle('on', mode === 'pc' && !!sid); b.hidden = mode === 'phone'; }
    document.body.classList.toggle('live-phone', mode === 'phone');
    document.body.classList.toggle('live-view', mode === 'phone' && !canEdit);
    dockPc();
    if (document.getElementById('liveCard') && mode !== 'phone') injectCard();
  }
  function onClick(e) {
    var b = e.target.closest ? e.target.closest('[data-live]') : null; if (!b) return; var a = b.getAttribute('data-live');
    if (a === 'fold') { qrOpen = !qrOpen; injectCard(); }
    else if (a === 'open') { modalOpen = true; paint(); }
    else if (a === 'close' || a === 'dismiss') { modalOpen = false; if (mode === 'off') state = 'off'; paint(); }
    else if (a === 'stop') stop();
    else if (a === 'startq') { userStopped = false; start(false).then(function () { modalOpen = false; paint(); injectCard(); }); }
    else if (a === 'kedit') { qrKind = 'edit'; paint(); injectCard(); }
    else if (a === 'kview') { qrKind = 'view'; paint(); injectCard(); }
    else if (a === 'png') dlPng(); else if (a === 'svg') dlSvg(); else if (a === 'print') printQr(); else if (a === 'share') share(); else if (a === 'copy') copyLink();
    else if (a === 'save') saveNow();
    else if (a === 'parts') { partsOpen = true; paint(); } else if (a === 'partsx') { partsOpen = false; paint(); }
    else if (a === 'leave' || a === 'reload') { stopLoop(); sid = ''; key = ''; mode = 'off'; state = 'off'; canEdit = false; paint(); try { history.replaceState(null, '', window.location.pathname); } catch (x) { /* address bar only */ } if (a === 'leave') toast('Disconnected from the PC. This phone now has its own copy.'); }
  }
  function onHeaderBtn() {
    if (mode === 'pc' && sid) { modalOpen = true; paint(); return; }
    userStopped = false; modalOpen = true; start(false).then(function () { paint(); injectCard(); });
  }

  /* ---------------------------------------------------------------- boot */
  ['input', 'change', 'keydown', 'pointerdown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, function () { lastInput = Date.now(); }, true); });
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#btnLive')) onHeaderBtn(); });
  function boot() {
    var b = document.getElementById('btnLive'); if (b && !HAS) b.title = 'Needs the Ultraplast backend (login endpoint in config.js)';
    var m = /[?&]live=([A-Za-z0-9_-]{20,64})(?:&|$)/.exec(window.location.search), k = /[?&]k=([A-Za-z0-9_-]{10,64})(?:&|$)/.exec(window.location.search);
    var tries = 0, w = setInterval(function () {
      var h = hook(); tries++;
      if (h && h.ready) { clearInterval(w); if (m && HAS) join(m[1], k ? k[1] : ''); }
      else if (tries > 200) clearInterval(w);
    }, 100);
  }
  window.UCPLive = { renew: renew, stop: stop, generated: generated, active: function () { return mode !== 'off' && !!sid; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
