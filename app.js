(function () {
  'use strict';

  const KEY = 'nobet-cizelgesi';
  const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const DOW = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];
  const FIXED_HOLIDAYS = ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29'];
  const HALF_HOLIDAYS = ['10-28'];
  // Diyanet takvimi. Sonraki yıllar açıklandıkça buraya eklenir.
  const RELIGIOUS = {
    2027: { full: ['03-09', '03-10', '03-11', '05-16', '05-17', '05-18', '05-19'], half: ['03-08', '05-15'] }
  };
  const DAYNAMES = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const TYPES = { bosluk: 'Boşluk talebi', nobet: 'Nöbet isteği', izin: 'Yıllık izin', rapor: 'Rapor', muaf: 'Nöbetten muaf' };
  const { RULES } = Scheduler;

  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...kids.filter(x => x != null));
    return el;
  }

  // ---------- Durum ----------
  function fresh() {
    const now = new Date(), t = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nurses = [];
    for (let i = 0; i < 10; i++) nurses.push({ id: uid() + i, name: '', type: i < 8 ? '24' : '8' });
    return { v: 1, y: t.getFullYear(), m: t.getMonth(), ward: '', needWeek: 2, needEnd: 2, nurses, entries: [], months: {} };
  }
  const valid = s => s && s.v === 1 && Array.isArray(s.nurses) && s.nurses.length > 0 && Array.isArray(s.entries) &&
    s.months && typeof s.months === 'object' && Number.isInteger(s.y) && s.m >= 0 && s.m < 12;

  let S, tab = 'ekip';
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* bozuk kayıt */ }
  if (valid(S)) tab = 'cizelge'; else S = fresh();
  function upgrade() { S.apart = S.apart || []; S.minSenior = S.minSenior || 0; }
  upgrade();

  // Geri alma: aylık çizelgenin değişiklikten önceki halleri (sayfa açıkken).
  const undo = [];
  function remember() {
    undo.push({ key: keyOf(S.y, S.m), json: JSON.stringify(month()) });
    if (undo.length > 30) undo.shift();
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { setStatus('Kaydedilemedi: tarayıcı depolamaya izin vermiyor.', true); }
  }

  // ---------- Tarih ve ay yardımcıları ----------
  const iso = (y, m, d) => y + '-' + pad(m + 1) + '-' + pad(d);
  const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
  const keyOf = (y, m) => y + '-' + pad(m + 1);
  const prevOf = (y, m) => (m ? [y, m - 1] : [y - 1, 11]);
  const month = (y = S.y, m = S.m) => {
    const mo = S.months[keyOf(y, m)] || (S.months[keyOf(y, m)] = {});
    for (const k of ['grid', 'lock', 'hol', 'prev']) mo[k] = mo[k] || {};
    return mo;
  };
  // 'tatil' | 'arife' | 'normal' (hafta sonu ayrıca değerlendirilir)
  const dayKind = (y, m, d) => {
    const mo = S.months[keyOf(y, m)], o = mo && mo.hol && mo.hol[d];
    if (o !== undefined) return o === true ? 'tatil' : o === false ? 'normal' : o;
    const k = pad(m + 1) + '-' + pad(d), rel = RELIGIOUS[y] || { full: [], half: [] };
    if (FIXED_HOLIDAYS.includes(k) || rel.full.includes(k)) return 'tatil';
    return HALF_HOLIDAYS.includes(k) || rel.half.includes(k) ? 'arife' : 'normal';
  };
  const dow = (y, m, d) => new Date(y, m, d).getDay();
  const nameOf = i => S.nurses[i].name.trim() || 'Hemşire ' + (i + 1);
  const showDate = s => { const [y, m, d] = s.split('-').map(Number); return d + ' ' + MONTHS[m - 1] + ' ' + y; };
  const entryOn = (nid, date, types) => S.entries.find(e => e.nid === nid && types.includes(e.type) && e.from <= date && date <= e.to);

  // Önceki aydan devir: önce elle girilen bilgi, yoksa önceki ayın çizelgesi.
  function lastPrevShift(n, y = S.y, m = S.m) {
    const manual = month(y, m).prev[n.id];
    if (manual !== undefined) return { day: manual, manual: true };
    const mo = S.months[keyOf(...prevOf(y, m))], row = mo && mo.made && mo.grid[n.id];
    const at = row ? row.lastIndexOf('24') : -1;
    return { day: at < 0 ? null : at + 1, manual: false };
  }

  // ---------- Motor girdisi ----------
  function buildInput(y = S.y, m = S.m) {
    const days = daysIn(y, m), mo = month(y, m);
    const [py, pm] = prevOf(y, m), pdays = daysIn(py, pm);
    const off = [], half = [], need = [], range = [...Array(days).keys()];
    for (const d of range) {
      const w = dow(y, m, d + 1), kind = dayKind(y, m, d + 1);
      off.push(w === 0 || w === 6 || kind === 'tatil');
      half.push(kind === 'arife');
      need.push(off[d] ? S.needEnd : S.needWeek);
    }
    const nurses = S.nurses.map(n => {
      const leave = range.map(d => { const e = entryOn(n.id, iso(y, m, d + 1), ['izin', 'rapor']); return e ? e.type : ''; });
      const p = lastPrevShift(n, y, m).day;
      let prevGap = null, prevCount = 0;
      if (p) {
        prevGap = pdays - p;
        for (let d = p + 1; d <= pdays; d++) if (!entryOn(n.id, iso(py, pm, d), ['izin', 'rapor'])) prevCount++;
      }
      return {
        type: n.type, leave, prevGap, prevCount, senior: !!n.senior, maxShifts: n.maxShifts || 0,
        duty8: range.map(d => !!entryOn(n.id, iso(y, m, d + 1), ['muaf'])),
        avoid: range.map(d => (n.avoid || []).includes(dow(y, m, d + 1))),
        wantOff: range.map(d => !!entryOn(n.id, iso(y, m, d + 1), ['bosluk'])),
        wantOn: range.map(d => !!entryOn(n.id, iso(y, m, d + 1), ['nobet'])),
        lock: range.map(d => (mo.lock[n.id] || {})[d + 1] || '')
      };
    });
    const at = id => S.nurses.findIndex(n => n.id === id);
    return { days, off, half, need, nurses, minSenior: S.minSenior, apart: S.apart.map(p => p.map(at)).filter(p => p[0] >= 0 && p[1] >= 0) };
  }

  // Son 3 ayda payından fazla (+) veya eksik (-) tutulan nöbetler; yeni ay bunu dengeler.
  function addCarry(input) {
    let [y, m] = prevOf(S.y, S.m);
    const sum = S.nurses.map(() => [0, 0]);
    for (let k = 0; k < 3; k++, [y, m] = prevOf(y, m)) {
      const mo = S.months[keyOf(y, m)];
      if (!mo || !mo.made) continue;
      const inp = buildInput(y, m), st = Scheduler.audit(inp, currentGrid(inp, month(y, m))).stats;
      const inMonth = S.nurses.map((n, i) => n.type === '24' && !!mo.grid[n.id] && st[i].share > 0);
      [['shifts', 'share'], ['weekend', 'shareW']].forEach(([got, share], c) => {
        let total = 0, avail = 0;
        st.forEach((s, i) => { if (inMonth[i]) { total += s[got]; avail += s[share]; } });
        st.forEach((s, i) => { if (inMonth[i] && avail) sum[i][c] += s[got] - total * s[share] / avail; });
      });
    }
    const clip = v => Math.max(-1.5, Math.min(1.5, v));
    input.nurses.forEach((n, i) => { n.carry = clip(sum[i][0]); n.carryW = clip(sum[i][1]); });
  }

  // Ekranda görünen çizelge: izin ve sabitlenen hücreler her zaman önceliklidir.
  function currentGrid(input, mo = month()) {
    return input.nurses.map((n, i) => {
      const row = Scheduler.fixedRow(n, input), saved = mo.grid[S.nurses[i].id];
      if (n.type === '24' && mo.made && saved) row.forEach((_, d) => {
        if (!n.leave[d] && !n.lock[d] && !n.duty8[d]) row[d] = saved[d] || '';
      });
      return row;
    });
  }

  // Oluşturduktan sonra girdiler değişti mi? (sabitlemeler hariç)
  const signature = input => JSON.stringify([input.need, input.off, input.minSenior, input.apart, input.nurses.map((n, i) =>
    [S.nurses[i].id, n.type, n.leave, n.wantOff.map(Number).join(''), n.wantOn.map(Number).join(''), n.prevGap,
      n.senior, n.maxShifts, n.duty8.map(Number).join(''), n.avoid.map(Number).join('')])]);

  function setStatus(text, stale) { $('status').textContent = text; $('status').className = stale ? 'stale' : ''; }

  function generate() {
    const mo = month(), from = mo.made ? Number($('fromDay').value) || 1 : 1;
    $('solve').disabled = true;
    setStatus('Hazırlanıyor…');
    setTimeout(() => {
      try {
        const input = buildInput(), sig = signature(input);
        if (from > 1) {
          const cur = currentGrid(input);
          input.nurses.forEach((n, i) => { for (let d = 0; d < from - 1; d++) n.lock[d] = cur[i][d] || '-'; });
        }
        addCarry(input);
        const { grid } = Scheduler.solve(input);
        remember();
        mo.grid = {};
        S.nurses.forEach((n, i) => { mo.grid[n.id] = grid[i]; });
        mo.made = true; mo.sig = sig;
        save();
      } finally {
        $('solve').disabled = false;
        render();
      }
    }, 30);
  }

  // ---------- Çizelge ----------
  let model;
  function renderGrid() {
    const { y, m } = S, mo = month(), input = buildInput(), grid = currentGrid(input), a = Scheduler.audit(input, grid);
    model = { input, grid, a };
    const days = [...Array(input.days).keys()];
    const denied = new Set(), errs = new Set();
    a.issues.forEach(x => {
      if (x.kind === 'offDenied' || x.kind === 'onDenied') denied.add(x.nurse + ':' + x.day);
      if (x.kind === 'consecutive' || x.kind === 'exempt') errs.add(x.nurse + ':' + x.day);
    });
    const we = d => (input.off[d] ? 'we' : '');

    const head = h('tr', null, h('th', null, 'Hemşire'), ...days.map(d => {
      const kind = dayKind(y, m, d + 1), what = { tatil: 'Resmî tatil', arife: 'Arife (yarım gün)', normal: 'Normal gün' }[kind];
      return h('th', { class: we(d) + ' ' + kind }, h('button', {
        title: what + '. Değiştirmek için tıklayın: normal, tatil, arife.',
        'aria-label': (d + 1) + ' ' + MONTHS[m] + ': ' + what,
        onclick: () => { mo.hol[d + 1] = { normal: 'tatil', tatil: 'arife', arife: 'normal' }[kind]; save(); render(); }
      }, String(d + 1), h('small', null, DOW[dow(y, m, d + 1)])));
    }), ...[['Nöbet', '24 saatlik nöbet sayısı'], ['Tatil günü', 'Hafta sonu ve tatilde çalışılan gün'], ['Saat', 'Çalışılan toplam saat'], ['Fark', 'Zorunlu mesaiye göre fazla (+) veya eksik (−) saat']].map(([t, tip]) => h('th', { class: 'sum', title: tip }, t)));

    const body = S.nurses.map((n, i) => {
      const inp = input.nurses[i], s = a.stats[i];
      return h('tr', null, h('th', null, h('button', { class: 'name', title: nameOf(i) + ': nöbetlerini göster ve paylaş', onclick: () => openPerson(i) }, nameOf(i))), ...days.map(d => {
        const v = grid[i][d], lv = inp.leave[d], want = !lv && (inp.wantOff[d] || inp.wantOn[d]), k = i + ':' + d;
        const cls = ['c'];
        if (lv) cls.push(lv); else if (v) cls.push('d' + v);
        if (want) cls.push('req', mo.made ? (denied.has(k) ? 'no' : 'ok') : '');
        if (inp.lock[d] && !lv) cls.push('lock');
        if (errs.has(k)) cls.push('err');
        const h8 = input.half[d] && !input.off[d] ? '08.00–13.00' : '08.00–16.00';
        const text = lv ? (lv === 'izin' ? 'İ' : 'R') : v === '8' && input.half[d] && !input.off[d] ? '5' : v;
        const what = lv ? TYPES[lv] : v === '24' ? '24 saat nöbet' : v === '8' ? h8 : 'Boş';
        const label = nameOf(i) + ', ' + (d + 1) + ' ' + MONTHS[m] + ': ' + what +
          (want ? ' (' + (inp.wantOff[d] ? TYPES.bosluk : TYPES.nobet) + ')' : '');
        return h('td', { class: we(d) }, h('button', { class: cls.join(' '), title: label, 'aria-label': label, onclick: e => openMenu(e.currentTarget, i, d) }, text));
      }), h('td', { class: 'sum' }, String(s.shifts)), h('td', { class: 'sum' }, String(s.weekend)), h('td', { class: 'sum' }, String(s.hours)), h('td', { class: 'sum', title: 'Zorunlu: ' + s.required + ' saat' }, signed(s.hours - s.required)));
    });

    const foot = [
      h('tr', null, h('th', null, '24 saat nöbetçi'), ...days.map(d => h('td', { class: mo.made && a.onDuty[d] < input.need[d] ? 'short' : we(d), title: 'Gereken: ' + input.need[d] }, String(a.onDuty[d]))), h('td', { colSpan: 4 })),
      h('tr', null, h('th', null, 'Sabah başlayan'), ...days.map(d => h('td', { class: we(d) }, String(a.morning[d]))), h('td', { colSpan: 4 }))
    ];
    $('grid').replaceChildren(h('thead', null, head), h('tbody', null, ...body), h('tfoot', null, ...foot));

    const old = Number($('fromDay').value) || 1;
    $('fromDay').replaceChildren(...days.map(d => h('option', { value: String(d + 1) }, d ? (d + 1) + ' ' + MONTHS[m] : 'Ayın başı')));
    $('fromDay').value = String(old <= input.days ? old : 1);
    $('fromWrap').hidden = !mo.made;
    $('clear').hidden = !mo.made && !Object.keys(mo.lock).length;
    $('undo').hidden = !undo.some(u => u.key === keyOf(y, m));
    $('csv').disabled = $('print').disabled = !mo.made;
    $('solve').textContent = mo.made ? 'Yeniden oluştur' : 'Çizelgeyi oluştur';
    if (!mo.made) setStatus('Bu ay için henüz çizelge oluşturulmadı.');
    else if (mo.sig !== signature(input)) setStatus('Bilgiler değişti, yeniden oluşturun.', true);
    else setStatus('');
    $('printTitle').textContent = (S.ward.trim() ? S.ward.trim() + ' – ' : '') + MONTHS[m] + ' ' + y + ' Nöbet Çizelgesi';
    renderIssues(mo, a);
  }
  const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);

  function renderIssues(mo, a) {
    const box = $('issues');
    box.replaceChildren();
    if (!mo.made) return;
    const day = d => (d + 1) + ' ' + MONTHS[S.m];
    const text = x => ({
      short: () => day(x.day) + ': ' + x.missing + ' nöbetçi eksik',
      consecutive: () => nameOf(x.nurse) + ', ' + day(x.day) + ': bir önceki gün 24 saat nöbetçi, çalışamaz',
      overMax: () => nameOf(x.nurse) + ': ' + day(x.day) + ' itibarıyla ' + x.gap + ' gün boşluk',
      offDenied: () => nameOf(x.nurse) + ', ' + day(x.day) + ': boşluk talebi karşılanamadı',
      exempt: () => nameOf(x.nurse) + ', ' + day(x.day) + ': nöbetten muaf, 24 saat nöbet yazılamaz',
      noSenior: () => day(x.day) + ': nöbette yeterli deneyimli hemşire yok',
      together: () => day(x.day) + ': ' + nameOf(x.nurse) + ' ve ' + nameOf(x.other) + ' aynı nöbette',
      avoidDenied: () => nameOf(x.nurse) + ', ' + day(x.day) + ': nöbet istemediği ' + DAYNAMES[dow(S.y, S.m, x.day + 1)] + ' gününe nöbet yazıldı',
      overLimit: () => nameOf(x.nurse) + ': kişisel sınırı olan ' + x.limit + ' nöbeti aştı',
      onDenied: () => nameOf(x.nurse) + ', ' + day(x.day) + ': nöbet isteği karşılanamadı',
      shortGap: () => nameOf(x.nurse) + ', ' + day(x.day) + ' nöbetinden önce yalnızca ' + x.gap + ' gün boşluk'
    })[x.kind]();
    const groups = [
      ['error', 'Düzeltilmesi gerekenler', 'error-head'],
      ['warn', 'Karşılanamayan talepler ve kurallar', ''],
      ['info', '2 günden kısa boşluklar', '']
    ];
    for (const [level, title, cls] of groups) {
      const list = a.issues.filter(x => x.level === level);
      if (!list.length) continue;
      box.append(h('h2', { class: cls }, title + ' (' + list.length + ')'));
      const ul = l => h('ul', null, ...l.map(x => h('li', null, text(x))));
      box.append(ul(list.slice(0, 8)));
      if (list.length > 8) box.append(h('details', null, h('summary', null, 'Kalan ' + (list.length - 8) + ' maddeyi göster'), ul(list.slice(8))));
    }
    if (!a.issues.length) box.append(h('p', { class: 'good' }, 'Bütün kurallar ve talepler karşılandı.'));
    if (mo.log && mo.log.length) box.append(h('h2', null, 'Nöbet değişiklikleri'), h('ul', null, ...mo.log.map(x => h('li', null, x))));
  }

  // ---------- Hücre menüsü ----------
  let menuFrom = null;
  function closeMenu(refocus) {
    if ($('menu').hidden) return;
    $('menu').hidden = true;
    if (refocus && menuFrom && menuFrom.isConnected) menuFrom.focus();
  }
  function writeCell(i, d, v) {
    const mo = month(), id = S.nurses[i].id, L = mo.lock[id] || (mo.lock[id] = {});
    if (v) L[d + 1] = v; else delete L[d + 1];
    if (!Object.keys(L).length) delete mo.lock[id];
    // Sabitleme kaldırılınca hücre o anki değerinde kalır.
    if (mo.made && mo.grid[id]) mo.grid[id][d] = v ? (v === '-' ? '' : v) : model.grid[i][d];
  }

  // Bir nöbeti devretmenin veya takas etmenin kural bozmayan yolları, en sorunsuzu başta.
  function swapOptions(i, d) {
    const { input, grid, a } = model, N = input.nurses, list = [];
    const count = (x, level) => x.issues.filter(y => y.level === level).length;
    const free = (j, day) => N[j].type === '24' && !N[j].leave[day] && !N[j].duty8[day] && !grid[j][day];
    const tryIt = (text, cells) => {
      const g = grid.map(row => row.slice());
      cells.forEach(([j, day, v]) => { g[j][day] = v === '-' ? '' : v; });
      const res = Scheduler.audit(input, g);
      if (count(res, 'error') > count(a, 'error')) return;
      list.push({ text, cells, warn: count(res, 'warn') - count(a, 'warn'), short: count(res, 'info') - count(a, 'info') });
    };
    const day = k => (k + 1) + ' ' + MONTHS[S.m];
    N.forEach((_, j) => {
      if (j === i || !free(j, d)) return;
      tryIt(nameOf(j) + ' devralsın', [[i, d, '-'], [j, d, '24']]);
      grid[j].forEach((v, e) => {
        if (v === '24' && free(i, e)) tryIt(nameOf(j) + ' ile takas: karşılığında ' + day(e) + ' nöbeti', [[i, d, '-'], [j, d, '24'], [j, e, '-'], [i, e, '24']]);
      });
    });
    return list.sort((x, y) => x.warn * 10 + x.short - y.warn * 10 - y.short);
  }
  function openSwap(i, d) {
    const opts = swapOptions(i, d), title = nameOf(i) + ', ' + (d + 1) + ' ' + MONTHS[S.m] + ' nöbetini değiştir';
    const row = o => h('button', {
      class: 'option', onclick: () => {
        remember();
        o.cells.forEach(([j, day, v]) => writeCell(j, day, v));
        const mo = month();
        (mo.log = mo.log || []).push(nameOf(i) + ', ' + (d + 1) + ' ' + MONTHS[S.m] + ': ' + o.text);
        save(); $('dialog').close(); render();
      }
    }, o.text, h('small', { class: o.warn > 0 || o.short > 0 ? 'meh' : 'fine' },
      o.warn > 0 ? o.warn + ' yeni uyarı oluşur' : o.short > 0 ? '1 günlük boşluk oluşur' : 'Kurallara uygun'));
    openDialog(title, opts.length
      ? [h('p', { class: 'note' }, 'Yalnızca kesin kuralları bozmayan seçenekler gösterilir.'), h('div', { class: 'options' }, ...opts.slice(0, 40).map(row))]
      : [h('p', null, 'Bu nöbeti kural bozmadan alabilecek hemşire yok.')]);
  }
  function openMenu(btn, i, d) {
    const n = S.nurses[i], inp = model.input.nurses[i], mo = month(), menu = $('menu');
    menuFrom = btn;
    const set = v => {
      remember();
      writeCell(i, d, v);
      save(); closeMenu(); render();
      const cell = $('grid').tBodies[0].rows[i].cells[d + 1].firstChild;
      cell.focus({ preventScroll: true });
    };
    const item = (label, fn) => h('button', { role: 'menuitem', onclick: fn }, label);
    menu.replaceChildren(h('p', null, nameOf(i) + ', ' + (d + 1) + ' ' + MONTHS[S.m]));
    if (inp.leave[d]) {
      menu.append(h('p', null, TYPES[inp.leave[d]] + ' günü; görev yazılamaz.'), item('İzin ve taleplere git', () => { closeMenu(); show('talep'); }));
    } else {
      menu.append(item('24 saat nöbet', () => set('24')), item('08.00–16.00 mesai', () => set('8')), item('Boş', () => set('-')));
      if (mo.made && model.grid[i][d] === '24') menu.append(item('Devret veya takas et…', () => { closeMenu(); openSwap(i, d); }));
      if (inp.lock[d]) menu.append(item('Sabitlemeyi kaldır', () => set('')));
    }
    menu.hidden = false;
    const r = btn.getBoundingClientRect(), w = menu.offsetWidth, ht = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8)) + scrollX + 'px';
    menu.style.top = (r.bottom + ht + 8 > innerHeight && r.top > ht + 8 ? r.top - ht - 4 : r.bottom + 4) + scrollY + 'px';
    menu.querySelector('button').focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', e => { if (!$('menu').contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', e => {
    if ($('menu').hidden) return;
    if (e.key === 'Escape') closeMenu(true);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const b = [...$('menu').querySelectorAll('button')], at = b.indexOf(document.activeElement);
      b[(at + (e.key === 'ArrowDown' ? 1 : b.length - 1)) % b.length].focus();
    }
  });

  // ---------- Pencereler ----------
  function openDialog(title, kids) {
    $('dialog').replaceChildren(h('div', { class: 'dhead' }, h('h2', { id: 'dtitle' }, title),
      h('button', { class: 'icon', 'aria-label': 'Kapat', onclick: () => $('dialog').close() }, '×')), ...kids);
    if (!$('dialog').open) $('dialog').showModal();
  }

  function openPerson(i) {
    const { input, grid, a } = model, days = grid[i].map((v, d) => [v, d]).filter(([v]) => v === '24').map(([, d]) => d);
    const s = a.stats[i], n = S.nurses[i], title = nameOf(i) + ', ' + MONTHS[S.m] + ' ' + S.y;
    const lines = days.map(d => (d + 1) + ' ' + MONTHS[S.m] + ' ' + DAYNAMES[dow(S.y, S.m, d + 1)] + ' 08.00 – ertesi gün 08.00');
    const text = title + (lines.length ? ' nöbetleri\n' + lines.join('\n') : ': 24 saat nöbeti yok') +
      (s.days8 ? '\n08.00 mesaisi: ' + grid[i].map((v, d) => (v === '8' ? d + 1 : 0)).filter(Boolean).join(', ') : '') + '\nToplam: ' + s.hours + ' saat';
    const area = h('textarea', { readOnly: true, value: text, rows: Math.min(16, text.split('\n').length + 1), 'aria-label': 'Nöbet listesi' });
    const copied = h('span', { role: 'status', class: 'fine' });
    openDialog(title, [area, h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: async () => {
        try { await navigator.clipboard.writeText(text); copied.textContent = 'Kopyalandı'; }
        catch (e) { area.select(); copied.textContent = 'Metin seçildi, Ctrl+C ile kopyalayın'; }
      } }, 'Metni kopyala'),
      h('button', { disabled: !days.length, onclick: () => ics(n, days) }, 'Telefon takvimi dosyası (.ics)'), copied)]);
  }
  function ics(n, days) {
    const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
    const at = d => { const t = new Date(S.y, S.m, d); return t.getFullYear() + pad(t.getMonth() + 1) + pad(t.getDate()) + 'T080000'; };
    const ev = days.flatMap(d => ['BEGIN:VEVENT', 'UID:' + n.id + '-' + at(d + 1) + '@nobet', 'DTSTAMP:' + stamp, 'DTSTART:' + at(d + 1), 'DTEND:' + at(d + 2), 'SUMMARY:24 saat nöbet', 'END:VEVENT']);
    download('nobet-' + keyOf(S.y, S.m) + '.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nobet Cizelgesi//TR', ...ev, 'END:VCALENDAR', ''].join('\r\n'), 'text/calendar');
  }

  function rulesText(n) {
    const p = S.apart.filter(x => x.includes(n.id)).length, out = [];
    if (n.senior) out.push('Deneyimli');
    if (n.maxShifts) out.push('En çok ' + n.maxShifts + ' nöbet');
    if ((n.avoid || []).length) out.push(n.avoid.map(d => DOW[d]).join(', ') + ' istemiyor');
    if (p) out.push(p + ' kişiyle ayrı');
    return out.join(' · ');
  }
  function openRules(i) {
    const n = S.nurses[i], done = () => { save(); render(); };
    const check = (label, on, fn) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: e => { fn(e.target.checked); done(); } }), label);
    const apart = j => S.apart.findIndex(p => p.includes(n.id) && p.includes(S.nurses[j].id));
    const others = S.nurses.map((x, j) => j).filter(j => j !== i && S.nurses[j].type === '24');
    openDialog(nameOf(i) + ': özel kurallar', [
      check('Deneyimli hemşire', !!n.senior, v => { n.senior = v; }),
      h('label', { class: 'inline' }, 'Ayda en çok nöbet', h('input', {
        type: 'number', min: 0, max: 16, value: n.maxShifts || '', placeholder: 'Sınırsız',
        onchange: e => { n.maxShifts = Math.max(0, Math.min(16, Math.round(Number(e.target.value)) || 0)); e.target.value = n.maxShifts || ''; done(); }
      })),
      h('fieldset', null, h('legend', null, 'Her hafta nöbet istemediği günler'), ...[1, 2, 3, 4, 5, 6, 0].map(d =>
        check(DAYNAMES[d], (n.avoid || []).includes(d), v => { n.avoid = (n.avoid || []).filter(x => x !== d).concat(v ? d : []); }))),
      h('fieldset', null, h('legend', null, 'Aynı nöbete yazılmasın'), ...others.map(j =>
        check(nameOf(j), apart(j) >= 0, v => { if (v) S.apart.push([n.id, S.nurses[j].id]); else S.apart.splice(apart(j), 1); })))
    ]);
  }

  // ---------- Yıllık özet ----------
  function renderSummary() {
    const sum = S.nurses.map(() => ({ shifts: 0, weekend: 0, hours: 0, required: 0, izin: 0, rapor: 0, asked: 0, met: 0 })), made = [];
    for (let m = 0; m < 12; m++) {
      const mo = S.months[keyOf(S.y, m)];
      if (!mo || !mo.made) continue;
      made.push(MONTHS[m]);
      const inp = buildInput(S.y, m), st = Scheduler.audit(inp, currentGrid(inp, month(S.y, m))).stats;
      S.nurses.forEach((n, i) => { if (mo.grid[n.id]) for (const k in sum[i]) sum[i][k] += st[i][k]; });
    }
    $('sumTitle').textContent = S.y + ' özeti';
    $('sumNote').textContent = made.length ? 'Çizelgesi oluşturulan aylar: ' + made.join(', ') + '.' : 'Bu yıl için henüz çizelge oluşturulmadı.';
    $('sumTable').replaceChildren(h('table', { class: 'list nums' },
      h('thead', null, h('tr', null, ...['Hemşire', 'Nöbet', 'Tatil günü', 'Çalışılan saat', 'Zorunlu saat', 'Fark', 'İzin günü', 'Rapor günü', 'Karşılanan talep günü'].map(x => h('th', null, x)))),
      h('tbody', null, ...sum.map((s, i) => h('tr', null, ...[nameOf(i), s.shifts, s.weekend, s.hours, s.required, signed(s.hours - s.required), s.izin, s.rapor, s.asked ? s.met + ' / ' + s.asked : '–'].map(x => h('td', null, String(x))))))));
    $('sumTable').hidden = !made.length;
  }

  // ---------- Hemşireler ----------
  function removeNurse(i) {
    const n = S.nurses[i];
    if (S.nurses.length === 1) return;
    const used = n.name.trim() || S.entries.some(e => e.nid === n.id) || Object.values(S.months).some(mo => mo.made && mo.grid[n.id]);
    if (used && !confirm(nameOf(i) + ' silinsin mi? İzinleri, talepleri ve çizelgelerdeki nöbetleri de silinir.')) return false;
    S.nurses.splice(i, 1);
    S.entries = S.entries.filter(e => e.nid !== n.id);
    S.apart = S.apart.filter(p => !p.includes(n.id));
    undo.length = 0;
    Object.values(S.months).forEach(mo => { for (const k of ['grid', 'lock', 'prev']) if (mo[k]) delete mo[k][n.id]; });
    return true;
  }
  const addNurse = () => S.nurses.push({ id: uid(), name: '', type: '24' });

  function renderTeam() {
    $('count').value = S.nurses.length;
    $('ward').value = S.ward;
    $('needWeek').value = S.needWeek;
    $('needEnd').value = S.needEnd;
    $('minSenior').value = S.minSenior;
    const [py, pm] = prevOf(S.y, S.m), pdays = daysIn(py, pm), mo = month();
    $('nurses').replaceChildren(...S.nurses.map((n, i) => {
      const last = lastPrevShift(n);
      const auto = last.manual ? null : last.day;
      const prev = h('select', {
        'aria-label': nameOf(i) + ': önceki ayki son nöbeti',
        onchange: e => {
          const v = e.target.value;
          if (v === 'auto') delete mo.prev[n.id]; else mo.prev[n.id] = Number(v);
          save(); render();
        }
      }, h('option', { value: 'auto' }, auto ? auto + ' ' + MONTHS[pm] + ' (çizelgeden)' : last.manual ? 'Otomatik' : 'Belirtilmedi'));
      for (let d = pdays; d > pdays - 10; d--) prev.append(h('option', { value: String(d) }, d + ' ' + MONTHS[pm]));
      prev.value = last.manual ? String(last.day) : 'auto';
      return h('tr', null,
        h('td', null, String(i + 1)),
        h('td', null, h('input', {
          type: 'text', value: n.name, maxLength: 60, placeholder: 'Hemşire ' + (i + 1), 'aria-label': (i + 1) + '. hemşirenin adı',
          oninput: e => { n.name = e.target.value; save(); },
          onkeydown: e => {
            if (e.key !== 'Enter') return;
            const next = $('nurses').rows[i + 1];
            if (next) next.querySelector('input').focus();
          }
        })),
        h('td', null, h('select', {
          'aria-label': nameOf(i) + ': çalışma şekli',
          onchange: e => { n.type = e.target.value; save(); render(); }
        }, h('option', { value: '24', selected: n.type === '24' }, '24 saat nöbet'), h('option', { value: '8', selected: n.type === '8' }, 'Sürekli 8 saat'))),
        h('td', null, n.type === '24' ? prev : null),
        h('td', null, n.type === '24' ? h('button', { class: 'rule', 'aria-label': nameOf(i) + ': özel kurallar', onclick: () => openRules(i) }, rulesText(n) || 'Ekle…') : null),
        h('td', null, S.nurses.length > 1 ? h('button', { class: 'link', 'aria-label': nameOf(i) + ' sil', onclick: () => { if (removeNurse(i)) { save(); render(); } } }, 'Sil') : null));
    }));
    renderCapacity();
  }

  function renderCapacity() {
    const dates = [...Array(daysIn(S.y, S.m)).keys()].map(d => iso(S.y, S.m, d + 1)), el = $('capacity');
    // Bütün ay izinli, raporlu veya muaf olanlar sayılmaz.
    const n = S.nurses.filter(x => x.type === '24' && dates.some(d => !entryOn(x.id, d, ['izin', 'rapor', 'muaf']))).length;
    // Nöbet aralığı 3-5 gün (2-4 gün boşluk) ise günde n/5 ile n/3 arası nöbetçi çıkar.
    const lo = Math.max(1, Math.ceil(n / (RULES.maxGap + 1))), hi = Math.floor(n / (RULES.idealGap + 1)), max = Math.floor(n / 2);
    const top = Math.max(S.needWeek, S.needEnd), low = Math.min(S.needWeek, S.needEnd);
    let t = n + ' nöbet hemşiresiyle ';
    if (hi >= lo) t += '2–4 gün boşluk için günde ' + (lo === hi ? lo : lo + '–' + hi) + ' nöbetçi uygundur.';
    else t += '2–4 günlük boşluk her gün sağlanamaz.';
    let bad = true;
    if (top > max) t += ' Günde ' + top + ' nöbetçi için hemşire sayısı yetmez.';
    else if (top > hi) t += ' Günde ' + top + ' nöbetçi istenirse bazı boşluklar 1 güne iner.';
    else if (low < lo) t += ' Günde ' + low + ' nöbetçi istenirse bazı boşluklar 4 günü aşar.';
    else bad = false;
    if (S.minSenior && !S.nurses.some(x => x.type === '24' && x.senior)) { t += ' Deneyimli kuralı için önce hemşirelerin özel kurallarından deneyimlileri işaretleyin.'; bad = true; }
    el.textContent = t;
    el.className = 'note' + (bad ? ' bad' : '');
  }

  // ---------- İzin ve talepler ----------
  function renderEntries() {
    const keep = $('eNurse').value;
    $('eNurse').replaceChildren(...S.nurses.map((n, i) => h('option', { value: n.id }, nameOf(i))));
    if (S.nurses.some(n => n.id === keep)) $('eNurse').value = keep;
    const first = iso(S.y, S.m, 1), last = iso(S.y, S.m, daysIn(S.y, S.m));
    if (!$('eFrom').value) { $('eFrom').value = first; $('eTo').value = first; }
    syncType();
    const list = S.entries.filter(e => e.from <= last && e.to >= first).sort((a, b) => (a.from < b.from ? -1 : 1));
    $('entryTitle').textContent = MONTHS[S.m] + ' ' + S.y + ' kayıtları';
    if (!list.length) { $('entries').replaceChildren(h('p', { class: 'note' }, 'Bu ay için izin, rapor veya talep girilmedi.')); return; }
    $('entries').replaceChildren(h('table', { class: 'list' },
      h('thead', null, h('tr', null, ...['Hemşire', 'Tür', 'Tarih', ''].map(t => h('th', null, t)))),
      h('tbody', null, ...list.map(e => {
        const i = S.nurses.findIndex(n => n.id === e.nid);
        return h('tr', null, h('td', null, nameOf(i)), h('td', null, TYPES[e.type]),
          h('td', null, e.from === e.to ? showDate(e.from) : showDate(e.from) + ' – ' + showDate(e.to)),
          h('td', null, h('button', { class: 'link', 'aria-label': nameOf(i) + ' ' + TYPES[e.type] + ' kaydını sil', onclick: () => { S.entries = S.entries.filter(x => x !== e); save(); render(); } }, 'Sil')));
      }))));
  }
  function syncType() {
    const single = $('eType').value === 'nobet';
    $('eToWrap').hidden = single;
    $('eHint').hidden = $('eType').value !== 'muaf';
    $('eFromLabel').textContent = single ? 'Gün' : 'İlk gün';
  }

  // ---------- Dosyalar ----------
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function csv() {
    const { input, grid, a } = model;
    const q = v => {
      let s = String(v);
      if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const days = [...Array(input.days).keys()];
    const rows = [['Hemşire', ...days.map(d => (d + 1) + ' ' + DOW[dow(S.y, S.m, d + 1)]), 'Nöbet', 'Tatil günü', 'Saat', 'Zorunlu', 'Fark']];
    grid.forEach((r, i) => rows.push([nameOf(i), ...r.map((v, d) => ({ izin: 'İ', rapor: 'R' })[input.nurses[i].leave[d]] || (v === '8' && input.half[d] && !input.off[d] ? '5' : v)), a.stats[i].shifts, a.stats[i].weekend, a.stats[i].hours, a.stats[i].required, a.stats[i].hours - a.stats[i].required]));
    rows.push(['24 saat nöbetçi', ...a.onDuty], ['Sabah başlayan', ...a.morning]);
    download('nobet-' + keyOf(S.y, S.m) + '.csv', '\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n'), 'text/csv');
  }

  // ---------- Genel ----------
  const TABS = ['ekip', 'talep', 'cizelge', 'ozet'];
  function show(t) { tab = t; render(); }
  function render() {
    closeMenu();
    $('title').textContent = MONTHS[S.m] + ' ' + S.y;
    TABS.forEach(t => {
      $(t).hidden = t !== tab;
      $('tab-' + t).setAttribute('aria-selected', String(t === tab));
      $('tab-' + t).tabIndex = t === tab ? 0 : -1;
    });
    ({ ekip: renderTeam, talep: renderEntries, cizelge: renderGrid, ozet: renderSummary })[tab]();
  }
  TABS.forEach((t, i) => {
    $('tab-' + t).onclick = () => show(t);
    $('tab-' + t).onkeydown = e => {
      const step = { ArrowRight: 1, ArrowLeft: 3 }[e.key];
      if (step) { const n = TABS[(i + step) % 4]; show(n); $('tab-' + n).focus(); }
    };
  });
  const move = by => {
    const t = new Date(S.y, S.m + by, 1);
    S.y = t.getFullYear(); S.m = t.getMonth();
    $('eFrom').value = ''; $('fromDay').value = '1';
    save(); render();
  };
  $('prev').onclick = () => move(-1);
  $('next').onclick = () => move(1);

  $('count').onchange = e => {
    const n = Math.max(1, Math.min(60, Math.round(Number(e.target.value)) || S.nurses.length));
    while (S.nurses.length < n) addNurse();
    while (S.nurses.length > n) if (!removeNurse(S.nurses.length - 1)) break;
    save(); render();
  };
  $('addNurse').onclick = () => { addNurse(); save(); render(); [...$('nurses').rows].pop().querySelector('input').focus(); };
  $('ward').oninput = e => { S.ward = e.target.value; save(); };
  for (const k of ['needWeek', 'needEnd', 'minSenior']) $(k).onchange = e => {
    S[k] = Math.max(0, Math.min(30, Math.round(Number(e.target.value)) || 0));
    e.target.value = S[k]; save(); renderCapacity();
  };

  $('eType').onchange = syncType;
  $('eFrom').onchange = () => { if (!$('eTo').value || $('eTo').value < $('eFrom').value) $('eTo').value = $('eFrom').value; };
  $('entryForm').onsubmit = e => {
    e.preventDefault();
    const type = $('eType').value, from = $('eFrom').value, to = type === 'nobet' ? from : $('eTo').value || from;
    const bad = to < from ? 'Son gün, ilk günden önce olamaz.' : '';
    $('eError').textContent = bad;
    if (bad) return;
    S.entries.push({ id: uid(), nid: $('eNurse').value, type, from, to });
    save(); render();
  };

  $('solve').onclick = generate;
  $('clear').onclick = () => {
    if (!confirm(MONTHS[S.m] + ' ' + S.y + ' çizelgesi ve elle sabitlenen hücreler silinsin mi? İzin ve talepler kalır.')) return;
    const mo = month();
    remember();
    mo.grid = {}; mo.lock = {}; mo.made = false; delete mo.sig; delete mo.log;
    save(); render();
  };
  $('undo').onclick = () => {
    const key = keyOf(S.y, S.m), at = undo.map(u => u.key).lastIndexOf(key);
    if (at < 0) return;
    const hol = month().hol, prev = month().prev;
    S.months[key] = Object.assign(JSON.parse(undo.splice(at, 1)[0].json), { hol, prev });
    save(); render();
  };
  $('dialog').addEventListener('click', e => { if (e.target === $('dialog')) $('dialog').close(); });
  $('csv').onclick = csv;
  $('print').onclick = () => window.print();
  $('backup').onclick = () => download('nobet-yedek.json', JSON.stringify(S), 'application/json');
  $('restore').onclick = () => $('restoreFile').click();
  $('restoreFile').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (err) { /* aşağıda bildirilir */ }
    if (!valid(data)) { alert('Bu dosya geçerli bir nöbet yedeği değil.'); return; }
    if (!confirm('Mevcut bilgilerin yerine yedekteki bilgiler yüklensin mi?')) return;
    S = data; upgrade(); undo.length = 0; save(); render();
  };

  render();
})();
