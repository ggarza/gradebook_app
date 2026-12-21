/* Tests for how the gradebook is kept in the browser's storage: the compact saved form of the change history, automatic
   copies (limits, compression), the history budget, the storage meter and the preview's separate storage.
   Run: node tests/storage.test.js   (Node 18+, no packages) */
'use strict';
const {boot, memStore, fakeData, fakeHistory, normHist, test, ok, eq, done} = require('./harness');

const KEY = 'gradebook-v1';
const app0 = boot();
const pack = h => app0.run('packHist')(JSON.parse(JSON.stringify(h)));
const unpack = h => app0.run('unpackHist')(JSON.parse(JSON.stringify(h)));
const roundTrip = h => unpack(JSON.parse(JSON.stringify(pack(h))));
/* Start the app on saved data (an object, saved as text), then save and start again on what it saved. */
const start = (d, opts = {}) => { const local = opts.local || memStore(); local.setItem(KEY, JSON.stringify(d)); return boot({...opts, local}); };
const restart = app => { app.run('saveNow()'); const local = memStore(); local.setItem(KEY, app.local.getItem(KEY)); return boot({local}); };
const histOf = app => normHist(app.run('DB.hist'));

/* ---------------- the compact form, entry by entry ---------------- */
const E = o => ({t: 1e12, s: 'S1', i: 'I1', k: 'g', a: '', z: '1', src: 'typed', sn: 'Test Learner', in: 'Quiz 1', ...o});
const same = (h, want = h) => {
  // what the format does on purpose: time is a number, missing before/after become '', missing k / how become null,
  // and an older entry without names takes the student's (item's) earlier name
  want = JSON.parse(JSON.stringify(want, (k, v) => k === 't' ? (+v || 0) : v));
  for (const k in want) for (const e of want[k]) { e.a ??= ''; e.z ??= ''; if (!('k' in e)) e.k = null; if (!('src' in e)) e.src = null; }
  eq(normHist(roundTrip(h)), normHist(unpack(want)));
};
test('history: an empty class history', () => same({c: []}));
test('history: times out of order, equal and far apart', () => same({c: [E({t: 5e12}), E({t: 1e12}), E({t: 1e12}), E({t: 1.7e12})]}));
test('history: older entries without names, k or how', () => same({c: [{t: 1, s: 'S1', i: 'I1', a: '', z: '1'}, {t: 2, s: 'S1', i: 'I1', a: '1', z: '2', sn: 'A'}]}));
test('history: a batch label without a batch id is kept', () => same({c: [E({bl: 'Odd label'}), E({t: 2e12})]}));
test('history: unknown extra fields are kept', () => same({c: [E({future: {x: [1, 2]}, flag: true}), E({bt: 'B1', bl: 'L', other: 0})]}));
test('history: unicode, quotes, new lines, long notes', () => same({c: [E({k: 'n', a: 'line1\nline2 "quoted" \\ back', z: 'Ñandú 🎉 ' + 'x'.repeat(5000), sn: 'Zoë “O’Brien”', in: 'Quiz <b>&</b>'})]}));
test('history: number-like and EX values stay text', () => same({c: [E({a: '0', z: '00'}), E({a: '1e3', z: 'EX'}), E({a: '', z: ' '}), E({a: '-0', z: '1.50'})]}));
test('history: the same text as student, item, batch and how', () => same({c: [E({s: 'X', i: 'X', bt: 'X', bl: 'X', src: 'X'}), E({s: 'X', i: 'Y', src: 'X'})]}));
test('history: blank names at the time (deleted student and item)', () => same({c: [E({sn: '', in: ''}), E({}), E({sn: '', in: ''})]}));
test('history: two classes keep separate tables', () => same({c1: [E({s: 'A'}), E({s: 'B'})], c2: [E({s: 'B'}), E({s: 'A', sn: 'Other'})]}));
test('history: a missing or odd time', () => same({c: [E({t: undefined}), E({t: 'abc'}), E({t: 3})]}));
test('history: names changing back and forth, students interleaved', () => same({c: [E({sn: 'A'}), E({s: 'S2', sn: 'B'}), E({sn: 'A2'}), E({s: 'S2', sn: 'B'}), E({sn: 'A'}), E({s: 'S2', sn: 'B2'})]}));
test('history: item renamed, renamed back, then deleted', () => same({c: [E({}), E({in: 'Quiz A'}), E({s: 'S2', sn: 'B', in: 'Quiz A'}), E({in: 'Quiz 1'}), E({in: ''})]}));
test('history: batches interleaved, a batch label changing', () => same({c: [E({bt: 'B1', bl: 'Import a'}), E({bt: 'B2', bl: 'Import b'}), E({bt: 'B1', bl: 'Import a'}), E({bt: 'B2', bl: 'Import b2'})]}));
test('history: packing is stable after a round trip', () => {
  const h = {c: [E({sn: 'A'}), E({s: 'S2', sn: 'B'}), E({sn: 'A2', bt: 'B1', bl: 'x'}), E({s: 'S2', sn: 'B', bt: 'B1', bl: 'x'})]};
  eq(JSON.stringify(pack(roundTrip(h))), JSON.stringify(pack(h)));
});
test('history: unpacking complete history again changes nothing', () => { const h = {c: [E({}), E({t: 2e12})]}; eq(normHist(unpack(unpack(h))), normHist(h)); });
test('history: damaged saved history doesn\'t stop loading', () => {
  const d = fakeData(); d.hist = {testclass0: {v: 2, d: ['S1'], e: [[1, 0, 9, 'g'], 'junk', null]}, other: {v: 99}, more: 'nope'};
  const app = start(d); ok(app.run('DB.classes.length') === 1, 'the class still loads');
});
test('history: saved about 80% smaller than complete entries', () => {
  const d = fakeHistory(fakeData({students: 30, items: 40}), 2000), full = JSON.stringify(d.hist).length, saved = JSON.stringify(pack(d.hist)).length;
  ok(saved < full * 0.3, `saved ${saved} of ${full}`);
});

/* ---------------- the app, start to finish ---------------- */
test('app: history saved in the older form is converted once the app starts', () => {
  const app = start(fakeHistory(fakeData({classes: 2}), 30));
  eq(app.run('OLD_HIST'), true, 'older form noticed');
  app.run('saveNow()');
  const saved = JSON.parse(app.local.getItem(KEY)).hist;
  ok(Object.values(saved).every(h => h.v === 2), 'every class saved in the compact form');
  const again = restart(app);
  eq(histOf(again), histOf(app), 'same history after reloading');
  eq(again.run('OLD_HIST'), false, 'no conversion needed the second time');
});
test('app: grades, renames, notes, undo/redo and an import batch survive saving and reloading', () => {
  const app = start(fakeHistory(fakeData(), 10));
  app.run(`(() => { const c = DB.classes[0], s = c.students[0], s2 = c.students[1], it = c.items[0];
    logCell(c, s.id, it.id, 'g', '', '8', 'typed'); logCell(c, s2.id, it.id, 'g', '', '9', 'typed');
    it.name = 'Quiz 1 (renamed)'; s.first = 'Renamed';
    logCell(c, s.id, it.id, 'g', '8', '10', 'typed'); logCell(c, s.id, it.id, 'n', '', 'Note with "quotes"\\nand a new line', 'typed');
    logCell(c, s.id, it.id, 'g', '10', '8', 'undo'); logCell(c, s.id, it.id, 'g', '8', '10', 'redo');
    const bt = uid(); for (const x of c.students) logCell(c, x.id, c.items[1].id, 'g', '', '7', 'import', bt, 'Import: test.csv'); })()`);
  const again = restart(app);
  eq(histOf(again), histOf(app));
  const h = again.run('DB.hist.testclass0');
  ok(h.some(e => e.i === 'testclass0item0' && e.in === 'Quiz 1'), 'earlier entries keep the old item name');
  ok(h.some(e => e.i === 'testclass0item0' && e.in === 'Quiz 1 (renamed)'), 'later entries have the new name');
  ok(h.filter(e => e.bl === 'Import: test.csv').length === 5, 'every entry of the batch has its label');
});
test('app: a deleted student and item keep their names in history', () => {
  const app = start(fakeHistory(fakeData(), 20));
  app.run('(() => { const c = DB.classes[0]; c.students.splice(0, 1); c.items.splice(0, 1); })()');
  const again = restart(app);
  eq(histOf(again), histOf(app));
  ok(again.run(`DB.hist.testclass0.some(e => e.s === 'testclass0stu0' && e.sn === 'Test Learner 1')`), 'the deleted student\'s name is still there');
});
test('app: a class in Recently deleted keeps its history; emptying Recently deleted removes it', () => {
  const app = start(fakeHistory(fakeData({classes: 2}), 15));
  app.run(`(() => { const x = DB.classes[1]; binPut('class', x.name, x.id, {cls: clone(x)}); DB.classes = DB.classes.filter(k => k !== x); })()`);
  let again = restart(app);
  eq(Object.keys(again.run('DB.hist')).length, 2, 'kept while in Recently deleted');
  eq(histOf(again), histOf(app));
  app.run('DB.bin = []; pruneHist(DB);');
  again = restart(app);
  eq(Object.keys(again.run('DB.hist')).join(), 'testclass0', 'removed for good');
});
test('app: restoring a backup (replace) keeps the history', () => {
  const d = fakeHistory(fakeData({classes: 2}), 12), app = start(d);
  app.run(`(() => { const c = DB.classes[0]; logCell(c, c.students[0].id, c.items[0].id, 'g', '1', '2', 'typed'); })()`);
  const backup = fakeHistory(fakeData({classes: 2}), 12, {t0: 1.8e12});
  app.run(`replaceDB(migrate(${JSON.stringify(backup)}), 'restore', 'Restore: test backup')`);
  const again = restart(app);
  eq(histOf(again), histOf(app));
  ok(again.run('DB.hist.testclass0.length') > 12, 'this browser\'s and the backup\'s history both kept');
});
test('app: merging history from another computer (ids matched) survives reloading', () => {
  const app = start(fakeHistory(fakeData(), 5));
  app.run(`(() => { const c = DB.classes[0], inc = [{t: 2e12, s: 'OTHER-S', i: 'OTHER-I', k: 'g', a: '', z: '5', src: 'merge', sn: 'From another computer', in: 'Their item', bt: 'MB', bl: 'Merge: x'}];
    unionHist(histOf(c.id), inc, new Map([['OTHER-S', c.students[0].id]]), new Map([['OTHER-I', c.items[0].id]])); })()`);
  const again = restart(app);
  eq(histOf(again), histOf(app));
  ok(again.run(`DB.hist.testclass0.some(e => e.sn === 'From another computer' && e.s === 'testclass0stu0')`), 'merged entry kept, with the matched student');
});
test('app: a downloaded backup has complete history', () => {
  const app = start(fakeHistory(fakeData(), 10)); app.run('saveNow()');
  ok(app.run(`(() => { const d = JSON.parse(JSON.stringify(DB)); return Object.values(d.hist).every(h => Array.isArray(h) && h.every(e => !Array.isArray(e) && typeof e.sn === 'string' && typeof e.in === 'string')); })()`));
});
test('app: another tab reads the compact form', () => {
  const app = start(fakeHistory(fakeData(), 10)); app.run('saveNow()');
  const other = boot();
  eq(normHist(other.run('migrate')(JSON.parse(app.local.getItem(KEY))).hist), histOf(app));
});
test('app: a class never keeps more than 5,000 changes, and they survive reloading', () => {
  const app = start(fakeData());
  app.run(`(() => { const c = DB.classes[0]; for (let n = 0; n < 5100; n++) logCell(c, c.students[n % 5].id, c.items[n % 4].id, 'g', String(n), String(n + 1), 'typed'); })()`);
  eq(app.run('DB.hist.testclass0.length'), 5000);
  eq(histOf(restart(app)), histOf(app));
});
test('app: history over its budget is trimmed quietly, oldest first; what remains reloads exactly', () => {
  const app = start(fakeHistory(fakeData({classes: 2}), 3000));
  app.run('QUOTA = 200000');
  const n = app.run('trimHistory()');
  ok(n > 0, 'some removed');
  ok(app.run('DB.histTrim && DB.histTrim.n') === n, 'noted for the storage meter');
  eq(app.toasts.length, 0, 'no toast');
  const again = restart(app);
  eq(histOf(again), histOf(app));
  ok(again.run(`Object.values(DB.hist).every(h => h.slice(0, 10).every(e => typeof e.sn === 'string' && typeof e.in === 'string'))`), 'the oldest remaining entries still have names');
  ok(again.run(`JSON.stringify(packHist(DB.hist)).length`) <= 200000 * 0.4, 'within 40% of the limit');
});
test('app: saving 50,000 changes (10 classes at the maximum) is quick', () => {
  const app = boot();
  app.run(`(() => { DB.hist = {}; for (let c = 0; c < 10; c++) { const h = DB.hist['c' + c] = []; for (let n = 0; n < 5000; n++) h.push({t: 1.79e12 + n * 9000, s: 'mxt7jfgv' + (n % 35), i: 'mxt7jfhe' + (n % 40), k: 'g', a: '', z: String(n % 100), src: 'typed', sn: 'Student ' + (n % 35), in: 'Item ' + (n % 40)}); } })()`);
  const t0 = performance.now(); app.run('JSON.stringify(packHist(DB.hist))'); const ms = performance.now() - t0;
  ok(ms < 200, `took ${ms.toFixed(0)} ms`);
});

/* ---------------- automatic copies ---------------- */
const copy = (id, kind, daysAgo, data = '{"classes":[]}') => ({id, kind, day: new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10), at: Date.now() - daysAgo * 864e5, label: id, n: 1, data});
test('copies: extra copies from the older limits (7 daily, 5 before) are removed when the app opens', () => {
  const local = memStore();
  local.setItem(KEY + ':auto', JSON.stringify([...[7, 6, 5, 4, 3, 2, 1].map(n => copy('d' + n, 'day', n)), ...[5, 4, 3, 2, 1].map(n => copy('b' + n, 'before', n - 0.5))]));
  const app = start(fakeData(), {local});
  const kinds = app.run('autoList()').map(x => x.kind);
  eq(kinds.filter(k => k === 'day').length, 2, 'daily copies'); eq(kinds.filter(k => k === 'before').length, 2, 'before copies');
  const at = app.run('autoList()').map(x => x.at); ok(at.every((t, i) => !i || at[i - 1] <= t), 'in date order');
});
test('copies: a new copy is compressed and reads back exactly', async () => {
  const app = start(fakeHistory(fakeData({classes: 2, students: 30, items: 40}), 50));
  for (const [f, ms] of app.timers.splice(0)) if (ms === 0) await f();
  await app.run('compacting || Promise.resolve()');
  const list = app.run('autoList()'); ok(list.length >= 1, 'a copy was made'); ok(list.every(x => x.z === 1), 'compressed');
  const text = await app.run('autoData')(list[list.length - 1]), d = JSON.parse(text);
  eq(d.classes.length, 2, 'both classes in the copy'); ok(!d.hist, 'copies leave history out');
});
test('copies: plain copies already saved are compressed when the app opens', async () => {
  const local = memStore(), plain = JSON.stringify(fakeData({students: 30, items: 40}));
  local.setItem(KEY + ':auto', JSON.stringify([copy('old', 'before', 1, plain)]));
  const app = start(fakeData(), {local});
  await app.run('compactAuto()');
  const x = app.run('autoList()').find(k => k.id === 'old');
  ok(x.z === 1 && x.data.length < plain.length / 2, `compressed to ${x.data.length} of ${plain.length}`);
  eq(await app.run('autoData')(x), plain, 'reads back exactly');
});

/* ---------------- storage meter and preview ---------------- */
test('meter: the browser\'s limit is measured closely and the temporary key is removed', () => {
  const local = memStore(500000), app = start(fakeData(), {local});
  const q = app.run('storageLimit()');
  ok(Math.abs(q - 500000) < 20000, `measured ${q}`);
  ok(!local.map.has(KEY + ':probe'), 'probe removed');
});
test('preview: sample data lives in the tab\'s session storage and never touches the real gradebook', () => {
  const local = memStore(), session = memStore();
  local.setItem(KEY, JSON.stringify(fakeData({classes: 1})));
  const realBefore = local.getItem(KEY);
  session.setItem(KEY + ':preview', JSON.stringify(fakeHistory(fakeData({classes: 3}), 5)));
  const app = boot({local, session, preview: true});
  eq(app.run('DB.classes.length'), 3, 'preview classes');
  app.run(`(() => { const c = DB.classes[0]; logCell(c, c.students[0].id, c.items[0].id, 'g', '', '1', 'typed'); })()`); app.run('saveNow()');
  eq(local.getItem(KEY), realBefore, 'real gradebook unchanged');
  ok([...local.map.keys()].every(k => !k.includes('preview')), 'nothing for the preview in local storage');
  ok(JSON.parse(session.getItem(KEY + ':preview')).hist.testclass0.v === 2, 'preview history saved compactly');
});

done();
