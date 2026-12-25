/*
 * video.js - DOWNLOAD VIDEO OF THE RUNNING CONVEYOR (3D 360 degree turn + 2D plan + 2D side view)
 * ---------------------------------------------------------------------------
 * Independent add-on module. It does not change any existing screen, calculation or drawing:
 *  - it adds one card ("Download video") on the results page, right under the 3D card;
 *  - it makes its OWN hidden copy of the 3D view (same engine, same inputs, same movable positions) and records that copy,
 *    so the 3D view the user is looking at is never rotated, paused or changed while recording;
 *  - the video is made in the browser (canvas + MediaRecorder). Nothing is uploaded anywhere.
 * Output: MP4 where the browser supports it (Chrome/Edge 126+, Safari), otherwise WebM (plays in Chrome, Edge, Firefox, VLC).
 */
(function () {
  'use strict';
  var W = window, D = document, REC = null, last = null;   // REC = running job, last = {url, name, size, type}
  var W_PX = 1280, H_PX = 720, BAR = 44, FOOT = 36, FPS = 30;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function app() { return W.UCPApp; }
  function projName() { try { return String((app().state().values || {}).projectName || '').trim().slice(0, 60); } catch (e) { return ''; } }
  function supported() { return !!(W.MediaRecorder && HTMLCanvasElement.prototype.captureStream); }
  function pickType() {
    var c = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (var i = 0; i < c.length; i++) { try { if (W.MediaRecorder.isTypeSupported(c[i])) return c[i]; } catch (e) { } }
    return '';
  }
  function stamp() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()); }
  function slug(s) { return String(s || 'conveyor').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'conveyor'; }

  /* ---- what each video contains ---- */
  var PARTS = {
    d3: { label: '3D view - 360\u00b0 turn', note: 'The conveyor runs while the camera turns once around it.' },
    plan: { label: '2D plan view (from above)', note: 'Top view, product moving along the belt.' },
    side: { label: '2D side view (elevation)', note: 'Side view, product moving along the belt.' }
  };
  var MODES = { all: ['d3', 'plan', 'side'], d3: ['d3'], plan: ['plan'], side: ['side'] };
  var NAMES = { all: 'full', d3: '3D-360', plan: '2D-plan', side: '2D-side' };

  function stop(msg) { if (REC) REC.cancel(msg || 'Cancelled.'); }

  function record(mode, secs) {
    if (REC) return;
    var ui = D.getElementById('videoCard'); if (!ui) return;
    var parts = MODES[mode] || MODES.all, total = 0, segs = [];
    parts.forEach(function (p) { var d = p === 'd3' ? secs : Math.max(4, Math.round(secs / 2)); segs.push({ key: p, dur: d }); total += d; });
    var host = D.createElement('div'); host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:0;top:0;width:' + W_PX + 'px;opacity:0;pointer-events:none;z-index:-1;overflow:hidden;height:' + (H_PX) + 'px';
    D.body.appendChild(host);
    var made; try { made = app().video(host, { compact: false }); } catch (e) { made = { why: 'The video view could not start (' + e.message + ').' }; }
    if (!made || made.why || !made.inst) { host.remove(); status(made && made.why || 'The video view could not start.', true); return; }
    var inst = made.inst, eng = host.querySelector('canvas');
    if (!eng) { try { inst.destroy(); } catch (e) { } host.remove(); status('The 3D view could not be prepared in this browser.', true); return; }
    var comp = D.createElement('canvas'); comp.width = W_PX; comp.height = H_PX; var cx = comp.getContext('2d');
    var type = pickType(), stream, rec, chunks = [], t0 = 0, raf = 0, segI = -1, segT0 = 0, y0 = -0.9, done = false;
    try { stream = comp.captureStream(FPS); rec = type ? new W.MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6000000 }) : new W.MediaRecorder(stream); }
    catch (e) { try { inst.destroy(); } catch (x) { } host.remove(); status('This browser cannot record video (' + e.message + '). Use Chrome or Edge.', true); return; }
    var outType = (rec.mimeType || type || 'video/webm').split(';')[0], ext = /mp4/.test(outType) ? 'mp4' : 'webm';
    rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
    function cleanup() { done = true; if (raf) W.cancelAnimationFrame(raf); try { inst.destroy(); } catch (e) { } try { host.remove(); } catch (e) { } try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { } D.removeEventListener('visibilitychange', onVis); REC = null; }
    function onVis() { if (D.hidden && REC) REC.cancel('Recording stopped because the tab was hidden. Keep this tab open and on screen while the video is made.'); }
    D.addEventListener('visibilitychange', onVis);
    rec.onstop = function () {
      if (REC && REC.cancelled) return;
      var blob = new Blob(chunks, { type: outType });
      cleanup();
      if (last && last.url) { try { URL.revokeObjectURL(last.url); } catch (e) { } }
      last = { url: URL.createObjectURL(blob), name: 'Ultraplast-' + slug(projName()) + '-' + NAMES[mode] + '-' + stamp() + '.' + ext, size: blob.size, type: outType, ext: ext, blob: blob };
      render();
    };
    function beginSeg(i) {
      segI = i; segT0 = W.performance.now(); var k = segs[i].key;
      try { inst.setView(k === 'd3' ? 'iso' : k === 'plan' ? 'top' : 'front'); if (inst.play) inst.play(); } catch (e) { }
      try { y0 = inst.state().yaw; } catch (e) { y0 = -0.9; }
    }
    function frame(now) {
      if (done) return;
      var el = (now || W.performance.now()) - t0, sTot = total * 1000;
      if (el >= sTot) { try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { } return; }
      var acc = 0, i = 0; for (; i < segs.length; i++) { if (el < (acc + segs[i].dur) * 1000) break; acc += segs[i].dur; }
      if (i !== segI) beginSeg(i);
      var seg = segs[i], tt = (el - acc * 1000) / (seg.dur * 1000);
      if (seg.key === 'd3') { try { inst.setCamera({ yaw: y0 - tt * Math.PI * 2, ortho: false }); inst.render(); } catch (e) { } }
      // composite: header bar, engine canvas (letterboxed), footer
      cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, W_PX, H_PX);
      cx.fillStyle = '#12151f'; cx.fillRect(0, 0, W_PX, BAR);
      cx.fillStyle = '#ffffff'; cx.font = '700 20px system-ui,Arial,sans-serif'; cx.textBaseline = 'middle'; cx.textAlign = 'left'; cx.fillText('ULTRAPLAST', 18, BAR / 2);
      cx.font = '500 16px system-ui,Arial,sans-serif'; cx.fillStyle = '#d9dce6'; var pn = projName(); if (pn) cx.fillText(pn, 175, BAR / 2);
      cx.textAlign = 'right'; cx.fillStyle = '#ffffff'; cx.font = '600 16px system-ui,Arial,sans-serif'; cx.fillText(PARTS[seg.key].label, W_PX - 18, BAR / 2);
      var ah = H_PX - BAR - FOOT, ew = eng.width || 1, eh = eng.height || 1, sc = Math.min(W_PX / ew, ah / eh), dw = ew * sc, dh = eh * sc;
      try { cx.drawImage(eng, (W_PX - dw) / 2, BAR + (ah - dh) / 2, dw, dh); } catch (e) { }
      cx.fillStyle = '#f2f3f7'; cx.fillRect(0, H_PX - FOOT, W_PX, FOOT);
      cx.fillStyle = '#555'; cx.font = '500 13px system-ui,Arial,sans-serif'; cx.textAlign = 'left'; cx.fillText('Indicative planning visual - not a manufacturing drawing. Ultraplast engineers must review and approve everything before anything is built.', 18, H_PX - FOOT / 2);
      // progress line
      cx.fillStyle = '#c8102e'; cx.fillRect(0, H_PX - 4, W_PX * (el / sTot), 4);
      if (el - (frame.lastUi || 0) > 250) { frame.lastUi = el; progress(el / sTot, Math.ceil((sTot - el) / 1000)); }
      raf = W.requestAnimationFrame(frame);
    }
    REC = { cancelled: false, cancel: function (msg) { REC.cancelled = true; try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { } cleanup(); render(); status(msg, true); } };
    render();
    beginSeg(0);
    // let the hidden 3D view draw its first frame, then start recording
    W.setTimeout(function () {
      if (done) return;
      try { rec.start(250); } catch (e) { REC && REC.cancel('Recording could not start: ' + e.message); return; }
      t0 = W.performance.now(); raf = W.requestAnimationFrame(frame);
    }, 400);
  }

  /* ---- card ---- */
  var secsSel = 12;
  function status(msg, bad) { var el = D.getElementById('videoMsg'); if (el) { el.textContent = msg || ''; el.className = 'videomsg' + (bad ? ' bad' : ''); } }
  function progress(p, left) {
    var b = D.getElementById('videoBar'), t = D.getElementById('videoLeft');
    if (b) b.style.width = Math.round(Math.min(1, p) * 100) + '%'; if (t) t.textContent = 'Recording... about ' + left + ' s left. Keep this tab open.';
  }
  function human(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function cardHtml() {
    var h = '<h3>Download video <small>3D 360&deg; and 2D, with the conveyor running</small></h3>';
    if (!supported()) return h + '<p class="videomsg bad">This browser cannot make videos. Please use Chrome or Edge on a PC (or Chrome on Android).</p>';
    if (REC) return h + '<div class="videoprog" role="progressbar" aria-label="Recording"><i id="videoBar"></i></div><p id="videoLeft" class="videomsg">Starting...</p><div class="livebtns"><button type="button" class="btn ghost sm" data-video="cancel">Cancel</button></div>';
    h += '<p class="note">Makes a video of the conveyor you see now (same inputs, same movable positions), recorded in your browser. The 3D view above is not touched. Video length is about ' + (secsSel + 2 * Math.max(4, Math.round(secsSel / 2))) + ' s for the full video.</p>' +
      '<div class="videobtns"><button type="button" class="btn" data-video="all">Full video: 3D 360&deg; + 2D plan + 2D side</button>' +
      '<button type="button" class="btn ghost" data-video="d3">3D 360&deg; only</button><button type="button" class="btn ghost" data-video="plan">2D plan only</button><button type="button" class="btn ghost" data-video="side">2D side only</button></div>' +
      '<label class="videolen">Time for the 3D turn <select id="videoSecs"><option value="8"' + (secsSel === 8 ? ' selected' : '') + '>8 s (fast)</option><option value="12"' + (secsSel === 12 ? ' selected' : '') + '>12 s</option><option value="20"' + (secsSel === 20 ? ' selected' : '') + '>20 s (slow)</option></select></label>' +
      '<p id="videoMsg" class="videomsg"></p>';
    if (last) h += '<div class="videoout"><video controls playsinline muted loop src="' + esc(last.url) + '"></video><div class="livebtns"><a class="btn sm" href="' + esc(last.url) + '" download="' + esc(last.name) + '">Download ' + esc(last.ext.toUpperCase()) + ' (' + human(last.size) + ')</a>' +
      (W.navigator && navigator.canShare && last.blob && navigator.canShare({ files: [new File([last.blob], last.name, { type: last.type })] }) ? '<button type="button" class="btn ghost sm" data-video="share">Share</button>' : '') + '</div>' +
      (last.ext === 'webm' ? '<p class="note">This browser saves WebM. It plays in Chrome, Edge, Firefox and VLC. For WhatsApp or PowerPoint, open it in Chrome on a PC or convert it to MP4 (any free converter).</p>' : '') + '</div>';
    return h;
  }
  function render() { var c = D.getElementById('videoCard'); if (c) { c.innerHTML = cardHtml(); } }
  function onClick(e) {
    var b = e.target.closest ? e.target.closest('[data-video]') : null; if (!b) return; var a = b.getAttribute('data-video');
    if (a === 'cancel') { stop('Cancelled.'); return; }
    if (a === 'share') { try { navigator.share({ files: [new File([last.blob], last.name, { type: last.type })], title: 'Ultraplast conveyor video' }); } catch (x) { } return; }
    if (MODES[a]) { var s = D.getElementById('videoSecs'); if (s) secsSel = +s.value || 12; record(a, secsSel); }
  }
  function inject() {
    var st = app() && app().state && app().state();
    var sim = D.getElementById('simCard'), c = D.getElementById('videoCard');
    if (!st || st.step !== 5 || !sim) { if (c && st && st.step !== 5) { c.remove(); } if (REC && st && st.step !== 5) stop('Recording stopped because you left the results page.'); return; }
    if (!c) {
      c = D.createElement('div'); c.id = 'videoCard'; c.className = 'card videocard'; c.addEventListener('click', onClick);
      c.addEventListener('change', function (e) { if (e.target && e.target.id === 'videoSecs') { secsSel = +e.target.value || 12; render(); } });
      sim.parentNode.insertBefore(c, sim.nextSibling); render();
    } else if (c.previousElementSibling !== sim && sim.nextElementSibling !== c) { sim.parentNode.insertBefore(c, sim.nextSibling); }
  }
  W.setInterval(inject, 700);
  W.UCPVideo = { record: record, stop: stop, last: function () { return last; }, supported: supported };
})();
