/* ========================================
   KIJ — Écosystème d'investissement : rendu de la page
   Zero dependencies. Données : js/investissement-data.js
   ======================================== */

(function () {
  'use strict';

  var D = window.KIJ_INVEST;
  if (!D) return;

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function fr(x) { return String(x).replace('.', ','); }
  function fold(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function total(m) { return m.s.reduce(function (a, b) { return a + b; }, 0); }
  function levelOf(t) {
    for (var i = 0; i < D.niveaux.length; i++) { if (t >= D.niveaux[i].min) return D.niveaux[i]; }
    return D.niveaux[D.niveaux.length - 1];
  }

  var items = D.moyens.map(function (m, i) {
    var t = total(m);
    return { m: m, rank: i + 1, t: t, lv: levelOf(t), key: fold(m.n + ' ' + m.cat + ' ' + m.why + ' ' + m.role) };
  });

  var cats = [];
  D.moyens.forEach(function (m) { if (cats.indexOf(m.cat) < 0) cats.push(m.cat); });

  var state = { cat: 'Tous', piege: false, q: '', asc: false };

  var listEl = document.getElementById('inv-list');
  var countEl = document.getElementById('inv-count');
  var chipsEl = document.getElementById('inv-chips');
  var searchEl = document.getElementById('inv-search');
  var sortEl = document.getElementById('inv-sort');

  /* Compteurs du bandeau */
  document.querySelectorAll('[data-count]').forEach(function (el) {
    var k = el.getAttribute('data-count');
    if (D[k]) el.textContent = D[k].length;
  });

  /* Critères */
  var critEl = document.getElementById('inv-crit');
  if (critEl) {
    critEl.innerHTML = D.criteres.map(function (c) {
      return '<div><strong>' + esc(c.k) + ' <span>/2</span></strong><p>' + esc(c.d) + '</p></div>';
    }).join('');
  }

  /* Fondations */
  var foundEl = document.getElementById('inv-found');
  if (foundEl) {
    foundEl.innerHTML = D.fondations.map(function (f, i) {
      return '<div class="inv-found-item"><span class="inv-found-num">' + (i + 1) + '</span><div><h3>' + esc(f.n) + '</h3><p>' + esc(f.d) + '</p></div></div>';
    }).join('');
  }

  /* Enveloppes */
  var envEl = document.getElementById('inv-env');
  if (envEl) {
    envEl.innerHTML = D.enveloppes.map(function (e) {
      var lv = levelOf(e.score);
      return '<tr>' +
        '<td data-l="Enveloppe"><strong>' + esc(e.n) + '</strong></td>' +
        '<td data-l="Difficulté"><span class="inv-pill" style="--lv:' + lv.couleur + '">' + fr(e.score) + ' / 10</span></td>' +
        '<td data-l="On y met">' + esc(e.contenu) + '</td>' +
        '<td data-l="Atout">' + esc(e.atout) + '</td>' +
        '<td data-l="Limite">' + esc(e.limite) + '</td>' +
        '</tr>';
    }).join('');
  }

  /* Filtres */
  function chip(label, pressed, attr) {
    return '<button type="button" class="inv-chip" ' + attr + ' aria-pressed="' + pressed + '">' + esc(label) + '</button>';
  }
  function renderChips() {
    chipsEl.innerHTML = ['Tous'].concat(cats).map(function (c) {
      return chip(c, state.cat === c, 'data-cat="' + esc(c) + '"');
    }).join('') + chip('⚠️ Pièges', state.piege, 'data-piege="1"');
  }

  function subRows(it) {
    return D.criteres.map(function (c, i) {
      var v = it.m.s[i];
      return '<span>' + esc(c.k) + '</span><b><i style="width:' + (v * 50) + '%"></i></b><span>' + fr(v) + '</span>';
    }).join('');
  }

  function row(it) {
    var m = it.m;
    return '<details class="inv-item" style="--lv:' + it.lv.couleur + '">' +
      '<summary>' +
        '<span class="inv-rank" aria-label="Rang ' + it.rank + '">' + it.rank + '</span>' +
        '<span class="inv-main"><span class="inv-name">' + esc(m.n) + '</span>' +
          '<span class="inv-meta"><span class="tag tag-blue">' + esc(m.cat) + '</span><span class="tag inv-layer">' + esc(m.role) + '</span>' +
          (m.piege ? '<span class="tag inv-piege">⚠️ Piège</span>' : '') + '</span></span>' +
        '<span class="inv-bar" aria-hidden="true"><i style="width:' + (it.t * 10) + '%"></i></span>' +
        '<span class="inv-score">' + fr(it.t) + '<small>/10</small></span>' +
      '</summary>' +
      '<div class="inv-body">' +
        '<p>' + esc(m.why) + '</p>' +
        '<dl class="inv-facts">' +
          '<div><dt>Ticket indicatif</dt><dd>' + esc(m.ticket) + '</dd></div>' +
          '<div><dt>Liquidité</dt><dd>' + esc(m.liq) + '</dd></div>' +
          '<div><dt>Niveau</dt><dd>N' + it.lv.id + ' — ' + esc(it.lv.nom) + '</dd></div>' +
        '</dl>' +
        '<div class="inv-sub">' + subRows(it) + '</div>' +
      '</div>' +
    '</details>';
  }

  function render() {
    var q = fold(state.q.trim());
    var shown = items.filter(function (it) {
      if (state.cat !== 'Tous' && it.m.cat !== state.cat) return false;
      if (state.piege && !it.m.piege) return false;
      if (q && it.key.indexOf(q) < 0) return false;
      return true;
    });
    if (state.asc) shown = shown.slice().reverse();

    if (!shown.length) {
      listEl.innerHTML = '<div class="inv-empty"><p>Aucun moyen ne correspond à ces filtres.</p>' +
        '<button type="button" class="btn btn-dark btn-sm" id="inv-reset">Tout afficher</button></div>';
    } else {
      var html = '', cur = null;
      shown.forEach(function (it) {
        if (it.lv !== cur) {
          cur = it.lv;
          var n = shown.filter(function (x) { return x.lv === cur; }).length;
          html += '<div class="inv-level" style="--lv:' + cur.couleur + '"><h3>Niveau ' + cur.id + ' — ' + esc(cur.nom) + '</h3><span>' + n + ' moyen' + (n > 1 ? 's' : '') + '</span></div>';
        }
        html += row(it);
      });
      listEl.innerHTML = html;
    }
    countEl.textContent = shown.length + ' moyen' + (shown.length > 1 ? 's' : '') + ' affiché' + (shown.length > 1 ? 's' : '') + ' sur ' + items.length;
  }

  chipsEl.addEventListener('click', function (e) {
    var b = e.target.closest('.inv-chip');
    if (!b) return;
    if (b.hasAttribute('data-piege')) state.piege = !state.piege;
    else state.cat = b.getAttribute('data-cat');
    renderChips();
    render();
  });

  searchEl.addEventListener('input', function () { state.q = searchEl.value; render(); });

  sortEl.addEventListener('click', function () {
    state.asc = !state.asc;
    sortEl.setAttribute('aria-pressed', String(state.asc));
    sortEl.textContent = state.asc ? 'Du plus facile au plus difficile ↑' : 'Du plus difficile au plus facile ↓';
    render();
  });

  listEl.addEventListener('click', function (e) {
    if (!e.target.closest('#inv-reset')) return;
    state.cat = 'Tous'; state.piege = false; state.q = ''; searchEl.value = '';
    renderChips();
    render();
  });

  renderChips();
  render();
})();
