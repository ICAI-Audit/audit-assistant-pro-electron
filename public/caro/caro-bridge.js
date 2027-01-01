/* ICAI VERA bridge for the CARO Reporting Tool.
 *
 * Loaded after the tool's own script. caro-tool.html is the owner's tool, unchanged but for the line that loads this file;
 * to take a newer version, replace the file and add that line again. Opened on its own, the bridge does nothing.
 *
 * Inside VERA:
 *  - the page holds one engagement, saved by VERA with the assignment; nothing about a client goes to localStorage;
 *  - company, year end and the other details VERA already has are filled in and cannot be typed over here;
 *  - the tool's own engagement list, backup files and delete are hidden, as the assignment takes their place;
 *  - its questions are shown in the page, because the browser blocks confirm() and alert() in a frame of the packaged app;
 *  - a finalised report or closed assignment is read only;
 *  - the finished text of every clause is saved with the answers (e.report), for VERA's Export tab;
 *  - an answered clause keeps the default wording it was answered with (a.tp), as "My custom wordings" differ between
 *    users and computers; choosing the answer again, or resetting it, takes the current one.
 * "My custom wordings" stay on this computer, kept apart for each VERA user.
 */
(function () {
  'use strict';
  if (window.parent === window) return;

  var host = window.parent;
  var post = function (msg) { host.postMessage(msg, location.protocol === 'file:' ? '*' : location.origin); };
  var linked = {};
  var locked = false;
  var letter = 'A';
  var wordingsKey = null;
  var lastSent = '';
  var READ_ONLY = 'Read only: the report is finalised or the assignment is closed';

  /* ---- storage: the assignment, not the browser ---- */
  store = { engs: {}, current: null };
  custom = {};
  // The tool also writes on beforeunload, so the write itself is stopped, not only save().
  var setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (key === KEY) return;
    setItem.call(this, key, value);
  };
  save = function () {
    var e = eng();
    if (!e || locked) return;
    keepWordings(e);
    e.report = finishedReport(e);
    var json = JSON.stringify(e);
    if (json === lastSent) return;
    lastSent = json;
    post({ type: 'caro-tool:save', state: json });
  };
  notifyHost = function () {};
  saveTpl = function () {
    try { localStorage.setItem(wordingsKey, JSON.stringify(custom)); } catch (e) { toast('Your wording could not be saved on this computer'); }
  };
  function readWordings() {
    try { return JSON.parse(localStorage.getItem(wordingsKey) || '{}') || {}; } catch (e) { return {}; }
  }

  /* ---- the text VERA exports ---- */
  var toolTpl = tpl;
  var inWordings = false;
  tpl = function (id, o) {
    var a = inWordings ? null : getA(id);
    return a && a.tp && a.o === o && a.tp.o === o ? a.tp.t : toolTpl(id, o);
  };
  function keepWordings(e) {
    Object.keys(e.ans).forEach(function (id) {
      var a = e.ans[id];
      if (!byId[id]) return;
      if (!a.o) delete a.tp;
      else if (!a.tp || a.tp.o !== a.o) a.tp = { o: a.o, t: toolTpl(id, a.o) };
    });
  }
  // The opening paragraph of a standalone annexure, read from the tool so that its words are kept in one place.
  var intro = null;
  function opening(e) {
    if (intro !== null) return intro;
    var type = e.meta.type;
    var page = document.createElement('div');
    e.meta.type = 'Standalone';
    try { page.innerHTML = toolWord(); } finally { e.meta.type = type; }
    var second = page.querySelectorAll('p')[1];
    intro = second ? second.textContent : '';
    return intro;
  }
  function finishedReport(e) {
    return {
      intro: opening(e),
      rows: CL.map(function (c) {
        var a = getA(c.id);
        if (!a || !a.o) return { id: c.id, o: null };
        var text = wording(c.id);
        var cols = tblCols(c.id, a.o);
        var rows = cols ? tblRows(c.id, a.o).filter(function (r) { return r.some(function (v) { return String(v || '').trim(); }); }) : [];
        return { id: c.id, o: a.o, text: text, blank: blanksMissing(c.id) || /_{4,}/.test(text), cols: rows.length ? cols : [], rows: rows };
      })
    };
  }
  var toolTemplates = renderTpl;
  renderTpl = function () { inWordings = true; try { toolTemplates(); } finally { inWordings = false; } };
  var toolReset = resetWd;
  resetWd = function (id) {
    toolReset(id);
    var a = A(id);
    if (a.ov[a.o] == null) { delete a.tp; save(); redrawRow(id); }
  };

  /* ---- look ---- */
  document.title = 'CARO';
  document.querySelector('.ttl').textContent = 'CARO';
  var toolDownload = download;
  download = function (name, content, type) { toolDownload(name.replace(/^CARO 2020 /, 'CARO '), content, type); };
  var css = document.createElement('style');
  css.textContent = 'body.vera-wait{visibility:hidden}.vera-ask{position:fixed;inset:0;background:rgba(17,24,39,.4);display:flex;align-items:center;justify-content:center;z-index:70}'
    + '.vera-ask>div{background:#fff;border-radius:10px;width:440px;max-width:92vw;padding:18px;line-height:1.5}.vera-ask p{margin:0 0 14px}'
    + '.vera-ask .acts{display:flex;justify-content:flex-end;gap:8px}.f [disabled]{background:#F3F5F8;color:#374151;opacity:1}'
    + 'body.vera-locked .ans button{cursor:default}';
  document.head.appendChild(css);
  document.body.classList.add('vera-wait');
  var items = document.querySelectorAll('#mn .dd > *');
  for (var i = 0; i < items.length; i++) {
    var action = items[i].getAttribute('onclick') || '';
    if (action.indexOf('openDetails') < 0 && action.indexOf("setTab('tpl')") < 0) items[i].style.display = 'none';
  }

  /* ---- questions, shown in the page ---- */
  window.alert = function (text) { toast(text); };
  function ask(text, yes) {
    var before = document.activeElement;
    var box = document.createElement('div');
    box.className = 'vera-ask';
    box.innerHTML = '<div role="alertdialog" aria-modal="true" aria-label="Please confirm"><p></p><div class="acts"><button class="btn">Cancel</button><button class="btn pri">OK</button></div></div>';
    box.querySelector('p').textContent = text;
    var close = function () { box.remove(); if (before && before.isConnected) before.focus(); };
    var buttons = box.querySelectorAll('button');
    buttons[0].onclick = close;
    buttons[1].onclick = function () { close(); yes(); };
    box.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') close();
      if (ev.key === 'Tab') { ev.preventDefault(); (document.activeElement === buttons[0] ? buttons[1] : buttons[0]).focus(); }
    });
    document.body.appendChild(box);
    buttons[0].focus();
  }
  // Runs the tool's own function; where it would have asked, asks in the page and runs it again with "OK" given.
  function asking(fn) {
    return function () {
      var args = arguments;
      var question = null;
      var run = function (answer) {
        var original = window.confirm;
        window.confirm = function (text) { if (!answer) question = text; return answer; };
        try { fn.apply(window, args); } finally { window.confirm = original; }
      };
      run(false);
      if (question !== null) ask(question, function () { run(true); });
    };
  }
  function writable(fn) {
    return function () {
      if (locked) { toast(READ_ONLY); return undefined; }
      return fn.apply(window, arguments);
    };
  }
  resetWd = writable(asking(resetWd));
  useEx2 = writable(asking(useEx2));
  saveStd = asking(saveStd);
  ans = writable(ans);
  addR = writable(addR);
  delR = writable(delR);
  allNA = writable(allNA);

  /* ---- read only ---- */
  var toolBind = bind;
  bind = function (root) {
    toolBind(root);
    if (!locked) return;
    root.querySelectorAll('input, textarea').forEach(function (el) { el.readOnly = true; });
  };

  /* ---- details held by VERA ---- */
  var toolDetails = openDetails;
  openDetails = function () {
    toolDetails();
    var body = document.getElementById('mBody');
    body.querySelectorAll('[data-k]').forEach(function (el) {
      if (locked || linked[el.dataset.k]) {
        el.disabled = true;
        if (linked[el.dataset.k]) el.title = 'Filled from VERA (assignment, audit report setup or firm settings)';
      }
    });
    body.querySelectorAll('[data-c]').forEach(function (el) {
      if (locked || el.dataset.c === 'app') el.disabled = true;
      if (el.dataset.c === 'app') el.title = 'Decided in Audit Report > Setup';
    });
    body.querySelectorAll('button').forEach(function (b) {
      if ((b.getAttribute('onclick') || '').indexOf('delEng2') >= 0) b.remove();
    });
  };
  function applyDetails(m) {
    linked = m.details || {};
    locked = Boolean(m.locked);
    letter = m.annexureLetter || 'A';
    document.body.classList.toggle('vera-locked', locked);
    var meta = eng().meta;
    Object.keys(linked).forEach(function (k) { if (linked[k]) meta[k] = linked[k]; });
  }
  // The annexure letter chosen in the audit report setup.
  var lettered = function (html) { return html.replace('ANNEXURE "A" ', function () { return 'ANNEXURE "' + esc(letter) + '" '; }); };
  var toolReport = reportHTML;
  reportHTML = function () { return lettered(toolReport.apply(window, arguments)); };
  var toolWord = wordBody;
  wordBody = function () { return lettered(toolWord.apply(window, arguments)); };

  /* ---- messages from the VERA page ---- */
  // Only VERA's own messages: the tool's listener for a general host would load whatever it is sent.
  window.addEventListener('message', function (ev) {
    if (ev.source !== host) return;
    var m = ev.data || {};
    if (m.type === 'caro-tool:init') {
      var saved = m.state || {};
      var e = {
        id: m.engagementId,
        meta: Object.assign({ type: 'Standalone', para: '1' }, saved.meta),
        ans: saved.ans || {},
        caro: Object.assign({}, saved.caro, { app: 'Yes' }), // VERA opens the tool only where CARO applies
        created: saved.created || new Date().toISOString()
      };
      store = { engs: {}, current: e.id };
      if (saved.report) e.report = saved.report;
      store.engs[e.id] = e;
      wordingsKey = TKEY + ':' + (m.userId || 'none');
      custom = readWordings();
      applyDetails(m);
      lastSent = JSON.stringify(e); // opening the tool saves nothing
      ui.para = null;
      render();
      document.body.classList.remove('vera-wait');
      // Answers saved before the finished text was kept with them.
      if (!e.report && Object.keys(e.ans).some(function (id) { return e.ans[id].o; })) save();
    } else if (m.type === 'caro-tool:details' && eng()) {
      applyDetails(m);
      render();
    }
  });

  post({ type: 'caro-tool:ready' });
})();
