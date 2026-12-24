/*
 * Nöbet çizelgesi motoru. Arayüzden bağımsızdır; tarayıcıda ve Node'da çalışır.
 *
 * input = {
 *   days:    ayın gün sayısı,
 *   off:     [gün] -> hafta sonu / resmi tatil mi,
 *   need:    [gün] -> o gün gereken 24 saat nöbetçi sayısı,
 *   nurses: [{
 *     type:      '24' | '8',
 *     leave:     [gün] -> '' | 'izin' | 'rapor',
 *     wantOff:   [gün] -> boşluk talebi var mı,
 *     wantOn:    [gün] -> nöbet isteği var mı,
 *     lock:      [gün] -> '' | '24' | '8' | '-'   (elle sabitlenen; '-' = çalışmasın),
 *     prevGap:   son nöbetinden ayın 1'ine kadar geçen boş gün (null = bilinmiyor),
 *     prevCount: bu günlerden izinli/raporlu olmayanların sayısı
 *     -- isteğe bağlı --
 *     duty8:     [gün] -> nöbetten muaf mı (hafta içi 8 saat çalışır),
 *     avoid:     [gün] -> düzenli olarak nöbet istemediği gün mü,
 *     senior:    deneyimli mi,
 *     maxShifts: ayda en çok nöbet (0 = sınırsız),
 *     carry, carryW: önceki aylarda payından fazla tuttuğu nöbet / tatil nöbeti
 *   }],
 *   -- isteğe bağlı --
 *   half:      [gün] -> yarım gün mesai mi (arife),
 *   minSenior: her nöbette en az deneyimli sayısı,
 *   apart:     [[i, j]] aynı gün nöbet tutmaması gereken hemşireler
 * }
 * Çizelge: grid[hemşire][gün] = '' | '24' | '8'. Günler 0'dan başlar.
 */
(function (root) {
  'use strict';

  const RULES = { minGap: 1, idealGap: 2, maxGap: 4 };

  // Büyük sayı = daha önemli kural.
  const COST = {
    consecutive: 10000, // nöbet çıkışı çalışma: asla
    vacancy: 3000,      // eksik nöbetçi
    apart: 1200,        // birlikte tutmaması gerekenler aynı nöbette
    senior: 900,        // nöbette deneyimli eksikliği
    overLimit: 2500,    // kişisel aylık nöbet sınırının aşılması
    overMax: 400,       // 4 günü aşan her boş gün
    request: 250,       // karşılanmayan talep
    shortGap: 60,       // 2 gün yerine 1 gün boşluk
    count: 40,          // nöbet sayısı adaleti (sapmanın karesi)
    beforeOff: 30,      // izin/talep sabahına nöbetten çıkma
    weekend: 15         // hafta sonu adaleti (sapmanın karesi)
  };

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // İsteğe bağlı alanları tamamlar.
  function normalize(input) {
    const no = new Array(input.days).fill(false);
    return Object.assign({ half: no, minSenior: 0, apart: [] }, input, {
      nurses: input.nurses.map(n => Object.assign({ duty8: no, avoid: no, senior: false, maxShifts: 0, carry: 0, carryW: 0 }, n))
    });
  }

  // Boşluk sınırına sayılmayan günler: izin, rapor, muafiyet ve 4 günden uzun boşluk talepleri.
  function exemptDays(nurse, days) {
    const ex = new Array(days).fill(false);
    for (let d = 0; d < days; d++) if (nurse.leave[d] || nurse.duty8[d]) ex[d] = true;
    for (let d = 0; d < days;) {
      if (!nurse.wantOff[d]) { d++; continue; }
      let e = d;
      while (e < days && nurse.wantOff[e]) e++;
      if (e - d > RULES.maxGap) for (let i = d; i < e; i++) ex[i] = true;
      d = e;
    }
    return ex;
  }

  // Motorun karar vermediği hücreler: sabitlemeler ile sürekli 8 saat çalışanların
  // ve nöbetten muaf olanların hafta içi mesaisi.
  function fixedRow(nurse, input) {
    const duty8 = nurse.duty8 || [];
    const row = [];
    for (let d = 0; d < input.days; d++) {
      const afterDuty = d > 0 ? row[d - 1] === '24' : nurse.prevGap === 0;
      if (nurse.leave[d]) row.push('');
      else if (nurse.lock[d]) row.push(nurse.lock[d] === '-' ? '' : nurse.lock[d]);
      else if ((nurse.type === '8' || duty8[d]) && !input.off[d] && !nurse.wantOff[d] && !afterDuty) row.push('8');
      else row.push('');
    }
    return row;
  }

  function solve(raw, options) {
    const input = normalize(raw);
    const opt = Object.assign({ seed: (Math.random() * 1e9) | 0, iterations: 220000, restarts: 3 }, options);
    const { days, nurses, off } = input;
    const rand = rng(opt.seed);
    const base = nurses.map(n => fixedRow(n, input));
    const ex = nurses.map(n => exemptDays(n, days));

    const pool = [];   // çizelgesi motor tarafından yazılan hemşireler
    nurses.forEach((n, i) => { if (n.type === '24') pool.push(i); });

    const cand = [];
    const open = [];   // her gün motorun dolduracağı yer sayısı
    for (let d = 0; d < days; d++) {
      let locked = 0;
      base.forEach(r => { if (r[d] === '24') locked++; });
      cand.push(pool.filter(i => !nurses[i].leave[d] && !nurses[i].lock[d] && !nurses[i].duty8[d]));
      open.push(Math.max(0, input.need[d] - locked));
    }

    // Adil pay: çalışabileceği gün sayısıyla orantılı.
    const avail = {}, availW = {};
    let sumA = 0, sumW = 0, slots = 0, slotsW = 0;
    pool.forEach(i => {
      avail[i] = availW[i] = 0;
      for (let d = 0; d < days; d++) if (!nurses[i].leave[d] && !nurses[i].duty8[d]) {
        avail[i]++; if (off[d]) availW[i]++;
      }
      sumA += avail[i]; sumW += availW[i];
    });
    for (let d = 0; d < days; d++) {
      const n = open[d] + pool.filter(i => base[i][d] === '24').length;
      slots += n; if (off[d]) slotsW += n;
    }

    function cost(i, row) {
      const n = nurses[i], exempt = ex[i];
      let c = 0, shifts = 0, wk = 0;
      let last = n.prevGap == null ? null : -1 - n.prevGap;
      let free = n.prevGap || 0;
      let cnt = Math.min(n.prevCount || 0, RULES.maxGap);
      for (let d = 0; d < days; d++) {
        const v = row[d];
        if (v === '24') {
          if (last !== null) {
            if (d - last === 1) c += COST.consecutive;
            else if (free < RULES.idealGap) c += COST.shortGap;
          }
          if (cnt > RULES.maxGap) c += COST.overMax * (cnt - RULES.maxGap);
          last = d; free = 0; cnt = 0; shifts++;
          if (off[d]) wk++;
          if (n.wantOff[d] || n.avoid[d]) c += COST.request;
          else if (d + 1 < days && (n.leave[d + 1] || n.wantOff[d + 1])) c += COST.beforeOff;
        } else {
          if (v === '8') { if (last === d - 1) c += COST.consecutive; }
          else { free++; if (!exempt[d]) cnt++; }
          if (n.wantOn[d]) c += COST.request;
        }
      }
      if (cnt > RULES.maxGap) c += COST.overMax * (cnt - RULES.maxGap);
      if (n.maxShifts && shifts > n.maxShifts) c += COST.overLimit * (shifts - n.maxShifts);
      const dev = shifts + n.carry - (sumA ? slots * avail[i] / sumA : 0);
      const devW = wk + n.carryW - (sumW ? slotsW * availW[i] / sumW : 0);
      return c + COST.count * dev * dev + COST.weekend * devW * devW;
    }

    // Aynı gün nöbet tutanların bileşimi: deneyimli sayısı ve birlikte tutmayacaklar.
    const seniors = nurses.map((n, i) => i).filter(i => nurses[i].senior);
    const minSenior = seniors.length ? input.minSenior : 0;
    const mixed = minSenior > 0 || input.apart.length > 0;
    function dayCost(grid, d) {
      if (!mixed) return 0;
      let c = 0;
      if (minSenior) {
        let s = 0;
        for (const i of seniors) if (grid[i][d] === '24') s++;
        const want = Math.min(minSenior, input.need[d]);
        if (s < want) c += COST.senior * (want - s);
      }
      for (const [a, b] of input.apart) if (grid[a][d] === '24' && grid[b][d] === '24') c += COST.apart;
      return c;
    }

    const openDays = [];
    for (let d = 0; d < days; d++) for (let k = 0; k < open[d]; k++) openDays.push([d, k]);

    let best = null, bestCost = Infinity;

    for (let r = 0; r < opt.restarts; r++) {
      const grid = base.map(row => row.slice());
      const slot = open.map(n => new Array(n).fill(-1));
      const costs = {};
      pool.forEach(i => { costs[i] = cost(i, grid[i]); });
      const dcost = open.map((_, d) => dayCost(grid, d));
      let total = pool.reduce((s, i) => s + costs[i], 0) + COST.vacancy * openDays.length + dcost.reduce((s, c) => s + c, 0);

      const canTake = (i, d) => !nurses[i].leave[d] && !nurses[i].lock[d] && !nurses[i].duty8[d] && grid[i][d] !== '24';

      const tryReplace = (d, k, inn, temp) => {
        const out = slot[d][k];
        if (out === inn) return;
        let delta = 0, cOut = 0, cIn = 0;
        if (out >= 0) { grid[out][d] = ''; cOut = cost(out, grid[out]); delta += cOut - costs[out]; }
        else delta -= COST.vacancy;
        if (inn >= 0) { grid[inn][d] = '24'; cIn = cost(inn, grid[inn]); delta += cIn - costs[inn]; }
        else delta += COST.vacancy;
        const cDay = dayCost(grid, d);
        delta += cDay - dcost[d];
        if (delta <= 0 || (temp > 0 && rand() < Math.exp(-delta / temp))) {
          if (out >= 0) costs[out] = cOut;
          if (inn >= 0) costs[inn] = cIn;
          dcost[d] = cDay;
          slot[d][k] = inn; total += delta;
        } else {
          if (out >= 0) grid[out][d] = '24';
          if (inn >= 0) grid[inn][d] = '';
        }
      };

      const trySwap = (d1, k1, d2, k2, temp) => {
        const a = slot[d1][k1], b = slot[d2][k2];
        if (d1 === d2 || a === b || a < 0 || b < 0 || !canTake(a, d2) || !canTake(b, d1)) return;
        grid[a][d1] = ''; grid[a][d2] = '24'; grid[b][d2] = ''; grid[b][d1] = '24';
        const ca = cost(a, grid[a]), cb = cost(b, grid[b]);
        const c1 = dayCost(grid, d1), c2 = dayCost(grid, d2);
        const delta = ca + cb - costs[a] - costs[b] + c1 + c2 - dcost[d1] - dcost[d2];
        if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
          costs[a] = ca; costs[b] = cb; dcost[d1] = c1; dcost[d2] = c2; slot[d1][k1] = b; slot[d2][k2] = a; total += delta;
        } else {
          grid[a][d1] = '24'; grid[a][d2] = ''; grid[b][d2] = '24'; grid[b][d1] = '';
        }
      };

      if (openDays.length && pool.length) {
        for (let it = 0; it < opt.iterations; it++) {
          const temp = 300 * Math.pow(1 / 300, it / opt.iterations);
          const [d, k] = openDays[(rand() * openDays.length) | 0];
          if (rand() < 0.5) {
            const [d2, k2] = openDays[(rand() * openDays.length) | 0];
            trySwap(d, k, d2, k2, temp);
          } else {
            const list = cand[d];
            const i = rand() < 0.02 || !list.length ? -1 : list[(rand() * list.length) | 0];
            if (i < 0 || canTake(i, d)) tryReplace(d, k, i, temp);
          }
        }
        // Son düzeltme: yalnızca iyileştiren tekli değişimler.
        for (let pass = 0; pass < 5; pass++) {
          const before = total;
          for (const [d, k] of openDays) {
            tryReplace(d, k, -1, 0);
            for (const i of cand[d]) if (canTake(i, d)) tryReplace(d, k, i, 0);
          }
          if (before - total < 1e-6) break;
        }
      }
      if (total < bestCost) { bestCost = total; best = grid; }
    }
    return { grid: best, cost: bestCost };
  }

  // Çizelgeyi kurallara göre denetler; elle yapılan değişikliklerden sonra da kullanılır.
  function audit(raw, grid) {
    const input = normalize(raw);
    const hasSenior = input.nurses.some(n => n.senior);
    const issues = [], stats = [], onDuty = [], morning = [];
    const add = (level, kind, day, nurse, extra) => issues.push(Object.assign({ level, kind, day, nurse }, extra));

    for (let d = 0; d < input.days; d++) {
      let c = 0, m = 0;
      grid.forEach(r => { if (r[d] === '24') c++; else if (r[d] === '8') m++; });
      onDuty.push(c); morning.push(c + m);
      if (c < input.need[d]) add('error', 'short', d, null, { missing: input.need[d] - c });
      if (hasSenior && c) {
        const s = grid.filter((r, i) => r[d] === '24' && input.nurses[i].senior).length;
        if (s < Math.min(input.minSenior, input.need[d])) add('warn', 'noSenior', d, null);
      }
      for (const [a, b] of input.apart) if (grid[a][d] === '24' && grid[b][d] === '24') add('warn', 'together', d, a, { other: b });
    }

    input.nurses.forEach((n, i) => {
      const row = grid[i], exempt = exemptDays(n, input.days);
      const s = { shifts: 0, days8: 0, weekend: 0, hours: 0, required: 0, asked: 0, met: 0, izin: 0, rapor: 0, share: 0, shareW: 0 };
      let last = n.prevGap == null ? null : -1 - n.prevGap;
      let free = n.prevGap || 0, cnt = Math.min(n.prevCount || 0, RULES.maxGap);
      const checkMax = d => { if (n.type === '24' && cnt > RULES.maxGap) add('warn', 'overMax', d, i, { gap: cnt }); };
      for (let d = 0; d < input.days; d++) {
        const v = row[d];
        if (v === '24') {
          if (last !== null) {
            if (d - last === 1) add('error', 'consecutive', d, i);
            else if (free < RULES.idealGap) add('info', 'shortGap', d, i, { gap: free });
          }
          checkMax(d);
          last = d; free = 0; cnt = 0; s.shifts++; s.hours += 24;
          if (input.off[d]) s.weekend++;
        } else if (v === '8') {
          if (last === d - 1) add('error', 'consecutive', d, i);
          s.days8++; s.hours += input.half[d] && !input.off[d] ? 5 : 8;
          if (input.off[d]) s.weekend++;
        } else { free++; if (!exempt[d]) cnt++; }
        if (n.leave[d]) { s[n.leave[d]]++; continue; }
        // Zorunlu mesai: izin ve rapor dışındaki iş günleri x 8 saat, arife 5 saat.
        if (!input.off[d]) s.required += input.half[d] ? 5 : 8;
        if (n.type === '24' && !n.duty8[d]) { s.share++; if (input.off[d]) s.shareW++; }
        if (v === '24' && n.duty8[d]) add('error', 'exempt', d, i);
        if (v === '24' && n.avoid[d] && !n.wantOff[d]) add('warn', 'avoidDenied', d, i);
        if (n.wantOff[d]) { s.asked++; if (v) add('warn', 'offDenied', d, i); else s.met++; }
        if (n.wantOn[d]) { s.asked++; if (v !== '24') add('warn', 'onDenied', d, i); else s.met++; }
      }
      checkMax(input.days - 1);
      if (n.maxShifts && s.shifts > n.maxShifts) add('warn', 'overLimit', input.days - 1, i, { limit: n.maxShifts });
      stats.push(s);
    });
    const rank = { error: 0, warn: 1, info: 2 };
    issues.sort((a, b) => rank[a.level] - rank[b.level] || a.day - b.day);
    return { issues, stats, onDuty, morning };
  }

  const api = { solve, audit, fixedRow, RULES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Scheduler = api;
})(typeof self !== 'undefined' ? self : this);
