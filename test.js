// Çalıştırma: node test.js
const assert = require('assert');
const { solve, audit } = require('./scheduler.js');

function make(n24, n8, need, tweak) {
  const days = 31, off = [], fill = v => new Array(days).fill(v);
  for (let d = 0; d < days; d++) off.push((d + 4) % 7 >= 5); // Ocak 2027: 1'i Cuma
  const nurses = [];
  for (let i = 0; i < n24 + n8; i++) nurses.push({
    type: i < n24 ? '24' : '8', leave: fill(''), wantOff: fill(false), wantOn: fill(false),
    lock: fill(''), prevGap: null, prevCount: 0
  });
  const input = { days, off, need: fill(need), nurses };
  if (tweak) tweak(input);
  return input;
}

function run(name, input, check) {
  const t = Date.now();
  for (let seed = 1; seed <= 5; seed++) {
    const { grid } = solve(input, { seed });
    const a = audit(input, grid);
    const count = k => a.issues.filter(x => x.kind === k).length;
    if (seed === 1) {
      const s = a.stats.filter((_, i) => input.nurses[i].type === '24');
      console.log(name, '| nöbet', s.map(x => x.shifts).join(','), '| h.sonu', s.map(x => x.weekend).join(','),
        '| eksik', count('short'), 'ardışık', count('consecutive'), '4+', count('overMax'),
        '1 gün', count('shortGap'), 'talep', count('offDenied') + count('onDenied'));
    }
    // Her durumda geçerli kesin kurallar
    assert.strictEqual(count('consecutive'), 0, name + ': ardışık nöbet');
    input.nurses.forEach((n, i) => n.leave.forEach((l, d) => { if (l) assert.strictEqual(grid[i][d], '', name + ': izinde çalışma'); }));
    input.nurses.forEach((n, i) => n.lock.forEach((l, d) => {
      if (l && !n.leave[d]) assert.strictEqual(grid[i][d], l === '-' ? '' : l, name + ': kilit bozuldu');
    }));
    check(count, a, grid);
  }
  console.log('   ', Math.round((Date.now() - t) / 5), 'ms/çözüm');
}

const clean = c => ['short', 'overMax', 'shortGap', 'offDenied', 'onDenied'].forEach(k => assert.strictEqual(c(k), 0, k));
const even = a => {
  const s = a.stats.filter(x => x.shifts).map(x => x.shifts);
  assert(Math.max(...s) - Math.min(...s) <= 1, 'dağılım dengesiz: ' + s);
};

run('8 hemşire, günde 2', make(8, 2, 2), (c, a, g) => {
  clean(c); even(a);
  assert.strictEqual(g[8].filter(v => v === '8').length, 21); // hafta içi gün sayısı
});

run('12 hemşire, günde 3', make(12, 0, 3), (c, a) => { clean(c); even(a); });

run('talep + izin + rapor', make(10, 1, 2, inp => {
  for (let d = 2; d <= 4; d++) inp.nurses[0].wantOff[d] = true;
  for (let d = 9; d <= 22; d++) inp.nurses[1].leave[d] = 'izin';
  for (let d = 14; d <= 18; d++) inp.nurses[2].leave[d] = 'rapor';
  inp.nurses[3].wantOn[11] = true;
  for (let d = 19; d <= 25; d++) inp.nurses[4].wantOff[d] = true;
  for (let d = 4; d <= 8; d++) inp.nurses[10].leave[d] = 'izin';
}), c => clean(c));

run('önceki aydan devir', make(8, 0, 2, inp => {
  inp.nurses[0].prevGap = inp.nurses[1].prevGap = 0;
  inp.nurses[2].prevGap = inp.nurses[2].prevCount = 4;
}), (c, a, g) => {
  clean(c);
  assert(g[0][0] === '' && g[1][0] === '');
  assert.strictEqual(g[2][0], '24');
});

run('kilitli hücreler', make(8, 1, 2, inp => {
  inp.nurses[0].lock[5] = '24'; inp.nurses[1].lock[5] = '-';
  inp.nurses[2].lock[7] = '8'; inp.nurses[8].lock[11] = '24';
}), (c, a) => { assert.strictEqual(c('short'), 0); a.onDuty.forEach(n => assert.strictEqual(n, 2)); });

run('sıkışık: 5 hemşire, günde 2', make(5, 0, 2), c => assert.strictEqual(c('short'), 0));
run('imkânsız: 3 hemşire, günde 2', make(3, 0, 2), c => assert(c('short') > 0));
run('fazla kadro: 14 hemşire, günde 2', make(14, 0, 2), c => { assert.strictEqual(c('short'), 0); assert(c('overMax') > 0); });
run('hiç nöbet hemşiresi yok', make(0, 3, 1), c => assert.strictEqual(c('short'), 31));

const never = (c, a, g) => { clean(c); ['noSenior', 'together', 'avoidDenied', 'overLimit', 'exempt'].forEach(k => assert.strictEqual(c(k), 0, k)); };
run('deneyimli + ayrı tutulacaklar + sabit gün + sınır', make(8, 1, 2, inp => {
  inp.minSenior = 1; inp.apart = [[0, 1], [2, 3]];
  [0, 1, 2, 3, 4].forEach(i => { inp.nurses[i].senior = true; });
  inp.nurses[5].avoid = inp.off.map((_, d) => (d + 5) % 7 === 2); // her Salı
  inp.nurses[6].maxShifts = 7;
}), never);

run('kişisel sınır 4 gün kuralından önce gelir', make(9, 0, 2, inp => { inp.nurses[0].maxShifts = 4; }), c => {
  assert.strictEqual(c('overLimit'), 0); assert.strictEqual(c('short'), 0);
});

run('ay ortasında nöbet muafiyeti ve arife', make(9, 0, 2, inp => {
  inp.nurses[0].duty8 = inp.off.map((_, d) => d >= 14);
  inp.half = inp.off.map((_, d) => d === 27);
}), (c, a, g) => {
  never(c, a, g);
  for (let d = 14; d < 31; d++) assert(g[0][d] !== '24');
  assert.strictEqual(g[0][18], '8');
  assert.strictEqual(a.stats[1].required, 21 * 8 - 3);
});

run('önceki aylardan alacak', make(8, 0, 2, inp => { inp.nurses[0].carry = 1.5; inp.nurses[1].carry = -1.5; }), (c, a) => {
  clean(c); assert(a.stats[0].shifts < a.stats[1].shifts);
});

run('hiç deneyimli yoksa kural uygulanmaz', make(8, 0, 2, inp => { inp.minSenior = 1; }), c => clean(c));

console.log('Tüm testler geçti.');
