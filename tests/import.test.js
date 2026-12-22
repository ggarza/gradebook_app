/* Tests for bringing data into the gradebook: grade files (Brightspace exports and other CSVs), backups (Restore from backup:
   merge, replace, replace everything, undo) and setup files (Share setup → Use a setup file). Ordinary files, odd ones, and
   malformed or corrupt ones: a bad file must be refused or read safely, never crash the app, erase a grade, or leave data that
   breaks the app, saving or the next start.
   Run: node tests/import.test.js   (Node 18+, no packages) */
'use strict';
const {boot, memStore, fakeData, fakeHistory, test, ok, eq, done} = require('./harness');

const KEY = 'gradebook-v1';

/* ---------------- helpers ---------------- */

/* A fake page element: remembers listeners, hands out a child element per selector. */
function fakeEl() {
  const kids = new Map(), on = {};
  return {
    innerHTML: '', value: '', checked: false, hidden: false, dataset: {}, style: {}, scrollTop: 0, on,
    classList: {add() {}, remove() {}, toggle() {}, contains: () => false},
    addEventListener: (t, f) => { (on[t] ||= []).push(f); },
    querySelector: sel => { if (!kids.has(sel)) kids.set(sel, fakeEl()); return kids.get(sel); },
    querySelectorAll: () => [], contains: () => false, close() {}, remove() {}, focus() {},
  };
}
/* Start the app on saved data (or empty), with dialogs and messages recorded instead of shown. */
function open(d, opts = {}) {
  const local = opts.local || memStore();
  if (d) local.setItem(KEY, typeof d === 'string' ? d : JSON.stringify(d));
  const app = boot({...opts, local});
  app.dialogs = []; app.msgs = []; app.alerts = [];
  app.ctx.__dlgs = app.dialogs; app.ctx.__msgs = app.msgs; app.ctx.__alerts = app.alerts; app.ctx.__fakeEl = fakeEl;
  app.run(`toast = (m, o) => { __msgs.push({m: String(m), warn: !!(o && o.warn), undo: o && o.action ? o.action.fn : null}); };
    alert = m => { __alerts.push(m); };
    openDialog = o => { const d = __fakeEl(); o.el = d; __dlgs.push(o); if (o.onOpen) o.onOpen(d); return d; };
    setView = () => {}; renderView = () => {}; focusGrid = () => {}; renderGrid = () => {}; paintActive = () => {}; renderFilterUI = () => {};`);
  app.db = () => app.run('DB');
  app.json = () => JSON.parse(app.run('JSON.stringify(DB.classes)'));
  app.last = () => app.msgs[app.msgs.length - 1] || {m: '', warn: false};
  app.dlg = () => app.dialogs[app.dialogs.length - 1];
  return app;
}
/* Press a dialog button by its label (what the onClick returns: false = the dialog stays open). */
function press(dlg, label) {
  const b = dlg.buttons.find(x => x.label.includes(label)); ok(b, `no “${label}” button in “${dlg.title}”`);
  return b.onClick ? b.onClick(dlg.el) : true;
}
/* Fire the dialog body's click / change listeners as if a control with these properties were used. */
function fire(dlg, type, target) {
  const body = dlg.el.querySelector('.dlg-b'), t = {dataset: {}, ...target};
  t.closest = t.closest || (sel => { const m = /^\[data-([a-z]+)\]$/.exec(sel); return m && t.dataset[m[1]] != null ? t : null; });
  for (const f of [...body.on[type] || [], ...dlg.el.on[type] || []]) f({target: t});
}
/* Import a CSV as the app does with a chosen or dropped file. If a preview opens, it's left open (app.dlg()). */
const importCSV = (app, text, fname = 'grades.csv') => { app.run('startImport')(text, fname); };
/* A backup file's text, as Download backup makes it. */
const backupOf = (data, extra = {}) => JSON.stringify({app: 'Gradebook', format: 1, savedAt: '2026-11-01T12:00:00.000Z', data, ...extra});
const restore = (app, text, fname = 'backup.json') => app.run('restoreFile')(text, fname);

/* Everything the app does with its data must still work: grades, targets, the Brightspace export, saving, and a fresh start on
   what was saved must give back exactly the same classes. Also checks ids are unique and grades are text. */
function healthy(app) {
  const problems = app.run(`(() => {
    const p = [];
    if (!Array.isArray(DB.classes)) return ['classes is not a list'];
    const cids = new Set();
    for (const c of DB.classes) {
      if (!c || typeof c !== 'object') { p.push('a class that is not an object'); continue; }
      if (cids.has(c.id)) p.push('two classes with id ' + c.id); cids.add(c.id);
      for (const [what, list] of [['student', c.students], ['item', c.items]]) {
        if (!Array.isArray(list)) { p.push(c.name + ': ' + what + 's is not a list'); continue; }
        const ids = new Set();
        for (const x of list) { if (!x || typeof x !== 'object') { p.push(c.name + ': a ' + what + ' that is not an object'); continue; }
          if (typeof x.id !== 'string' || !x.id) p.push(c.name + ': a ' + what + ' without an id'); if (ids.has(x.id)) p.push(c.name + ': two ' + what + 's with id ' + x.id); ids.add(x.id); }
      }
      for (const sid in c.g) for (const iid in c.g[sid]) { const v = c.g[sid][iid]; if (typeof v !== 'string' && typeof v !== 'number') p.push(c.name + ': a grade that is ' + typeof v); }
      try { const giv = givenSet(c); for (const s of c.students) gradeFor(c, s.id, giv); ltTargets(c); buildExport(c, c.items, true); }
      catch (e) { p.push(c.name + ': ' + e.message); }
    }
    if (DB.cur != null && !DB.classes.some(c => c.id === DB.cur)) p.push('the open class does not exist');
    if (({}).polluted !== undefined || Object.prototype.polluted !== undefined) p.push('Object.prototype was changed');
    return p;
  })()`);
  eq(problems.join('; '), '', 'problems in the data');
  app.run('saveNow()');
  eq(app.alerts.length, 0, 'saving failed');
  const local = memStore(); local.setItem(KEY, app.local.getItem(KEY));
  const again = open(null, {local});
  eq(again.run('LOAD_PROBLEM'), null, 'the next start could not read what was saved');
  // loading fills in defaults (e.g. retestOf: null), so the students, items, grades and notes are compared, then a second
  // save and start must give back exactly the same
  eq(JSON.stringify(core(again)), JSON.stringify(core(app)), 'what was saved loads back differently');
  again.run('saveNow()'); const local2 = memStore(); local2.setItem(KEY, again.local.getItem(KEY));
  eq(JSON.stringify(open(null, {local: local2}).json()), JSON.stringify(again.json()), 'a second save and start changes the data');
  return again;
}
/* What a class is made of: students, items (main settings), grades and notes. */
const core = app => app.json().map(c => ({id: c.id, name: c.name, students: c.students, g: c.g, notes: c.notes,
  items: c.items.map(i => ({id: i.id, name: i.name, type: i.type, max: i.max, pf: !!i.pf, cat: i.cat}))}));
const grade = (app, ci, sid, iid) => app.run(`(c => c.g[${JSON.stringify(sid)}]?.[${JSON.stringify(iid)}] ?? '')`)(app.db().classes[ci]);
/* A class with obviously fake students who have Brightspace usernames, and some grades. */
function classData({students = 4, items = 3, grades = true} = {}) {
  const d = fakeData({students, items});
  const c = d.classes[0];
  if (grades) c.students.forEach((s, k) => { c.g[s.id] = {}; c.items.forEach((it, j) => { if ((k + j) % 3) c.g[s.id][it.id] = String(k + j); }); });
  return d;
}
const bsHeader = (name, max = 10) => `${name} Points Grade <Numeric MaxPoints:${max}>`;
const csv = rows => rows.map(r => r.map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\r\n') + '\r\n';
/* Junk JSON values to put anywhere. */
const JUNK = [null, 0, 1, -1, 1e308, '', 'x', true, false, [], [null], {}, {a: 1}, '<img src=x onerror=alert(1)>'];

/* ================= grade files (CSV) ================= */

test('csv: a Brightspace export fills blank cells and is imported right away', () => {
  const app = open(classData());
  const c = app.db().classes[0], s = c.students, it = c.items;
  const before = app.json();
  const blank = s.flatMap(x => it.map(i => [x, i])).find(([x, i]) => !c.g[x.id]?.[i.id]);
  importCSV(app, csv([['Username', bsHeader('Quiz 1'), bsHeader('Quiz 2'), bsHeader('Quiz 3'), 'End-of-Line Indicator'],
    ...s.map(x => [x.username, ...it.map(i => c.g[x.id]?.[i.id] ?? (x === blank[0] && i === blank[1] ? '7' : '')), '#'])]));
  eq(app.dialogs.length, 0, 'no preview needed');
  ok(/Imported/.test(app.last().m), app.last().m);
  eq(grade(app, 0, blank[0].id, blank[1].id), '7');
  // every grade that was there is still there
  for (const x of before[0].students) for (const i of before[0].items) { const v = before[0].g[x.id]?.[i.id]; if (v) eq(grade(app, 0, x.id, i.id), v); }
  ok(app.db().classes[0].items[0].bsHeader, 'the item remembers its Brightspace column');
  healthy(app);
});
test('csv: blank cells in the file never erase a grade', () => {
  const app = open(classData());
  const c = app.db().classes[0];
  importCSV(app, csv([['Username', bsHeader('Quiz 1'), bsHeader('Quiz 2'), bsHeader('Quiz 3')], ...c.students.map(x => [x.username, '', '', ''])]));
  const dlg = app.dlg(); if (dlg) press(dlg, 'Import');
  for (const x of c.students) for (const i of c.items) { const v = classData().classes[0].g[x.id]?.[i.id]; if (v) eq(grade(app, 0, x.id, i.id), v); }
  healthy(app);
});
test('csv: rows in any order, usernames with # and other letter case still match', () => {
  const app = open(classData({grades: false}));
  const c = app.db().classes[0];
  importCSV(app, csv([['Username', bsHeader('Quiz 1')], ...c.students.slice().reverse().map((x, k) => ['#' + x.username.toUpperCase(), String(k)])]));
  eq(app.dialogs.length, 0, 'no preview needed');
  c.students.slice().reverse().forEach((x, k) => eq(grade(app, 0, x.id, c.items[0].id), String(k)));
  healthy(app);
});
test('csv: a grade that differs from the app opens the preview; another app\'s file keeps the app\'s value', () => {
  const app = open(classData());
  const c = app.db().classes[0], x = c.students.find(s => c.g[s.id]?.[c.items[0].id]), was = c.g[x.id][c.items[0].id];
  importCSV(app, csv([['Username', 'Quiz 1'], [x.username, '9.5']]));
  ok(app.dlg() && /differ/.test(app.run('S.imp.why')), 'preview opened because a grade differs');
  press(app.dlg(), 'Import');
  eq(grade(app, 0, x.id, c.items[0].id), was);
  healthy(app);
});
test('csv: undo after an import puts the class back as it was', () => {
  const app = open(classData());
  const before = JSON.stringify(app.json());
  const c = app.db().classes[0];
  importCSV(app, csv([['Username', bsHeader('Quiz 1'), bsHeader('New quiz')], ...c.students.map(x => [x.username, '', '5'])]));
  if (app.dlg()) press(app.dlg(), 'Import');
  ok(app.db().classes[0].items.length === 4, 'the new item was added');
  const u = app.msgs.find(m => m.undo); ok(u, 'undo was offered'); u.undo();
  const after = app.json(); eq(JSON.stringify(after.map(k => ({...k, mod: {}}))), JSON.stringify(JSON.parse(before).map(k => ({...k, mod: {}}))));
  healthy(app);
});
test('csv: rows that match no student are skipped, not added, in a class that has students', () => {
  const app = open(classData());
  const c = app.db().classes[0];
  importCSV(app, csv([['Username', 'First Name', 'Last Name', 'Quiz 1'], [c.students[0].username, 'Test', 'Learner 1', '3'], ['nobody99', 'Made', 'Up', '4']]));
  ok(app.dlg(), 'preview opened');
  press(app.dlg(), 'Import');
  eq(app.db().classes[0].students.length, c.students.length, 'no student added');
  healthy(app);
});
test('csv: a roster into a new class (no class open)', () => {
  const app = open(null);
  importCSV(app, csv([['Last Name', 'First Name', 'Email', 'Quiz 1 (/10)'], ['Learner', 'Test', 'tl@example.com', '8'], ['Student', 'Fake', 'fs@example.com', '']]), 'Grades_Test_section.csv');
  ok(app.dlg(), 'preview opened (it doesn\'t match an existing class)');
  press(app.dlg(), 'Import');
  const k = app.db().classes[0];
  eq(k.name, 'Test section'); eq(k.students.length, 2); eq(k.items[0].max, 10);
  healthy(app);
});
test('csv: a new class can\'t take the name of one that exists', () => {
  const app = open(classData());
  app.run('DB.cur = null');
  importCSV(app, csv([['Username', 'Quiz 9'], ['zz1', '1']]), 'Test class 1.csv');
  const r = press(app.dlg(), 'Import');
  eq(r, false, 'the preview stays open'); ok(app.last().warn, 'a warning is shown');
  eq(app.db().classes.length, 1);
  healthy(app);
});

/* ---- malformed and odd grade files ---- */
const odd = {
  'an empty file': '',
  'only a byte order mark': '\uFEFF',
  'only blank lines': '\r\n\r\n\n',
  'only a header row': 'Username,Quiz 1\r\n',
  'no column that identifies students': 'Score,Other\r\n1,2\r\n',
  'binary garbage': Array.from({length: 4000}, (_, i) => String.fromCharCode((i * 7919) % 256)).join(''),
  'a PDF opened by mistake': '%PDF-1.7\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog >>\nendobj\n\x00\x00\x01',
  'a backup dropped as CSV text': backupOf(fakeData()),
  'an unterminated quote': 'Username,Quiz 1\r\ntl1,"5\r\ntl2,6\r\n',
  'a quote in the middle of a field': 'Username,Quiz 1\r\ntl1,5"6\r\ntl2,"7"8\r\n',
  'ragged rows (missing and extra cells)': 'Username,Quiz 1,Quiz 2\r\ntl1\r\ntl2,1,2,3,4,5\r\n,,\r\n',
  'duplicate grade columns': 'Username,Quiz 1,Quiz 1,quiz 1 \r\ntl1,1,2,3\r\n',
  'duplicate identity columns': 'Username,Username,Quiz 1\r\ntl1,tl2,4\r\n',
  'blank and whitespace headers': ' , ,Username,  ,Quiz 1\r\na,b,tl1,c,4\r\n',
  'values that aren\'t scores': 'Username,Quiz 1\r\ntl1,abc\r\ntl2,-5\r\ntl3,1e400\r\ntl4,NaN\r\ntl5,Infinity\r\n',
  'numbers in odd forms': 'Username,Quiz 1 (/10)\r\ntl1, 7 \r\ntl2,0x10\r\ntl3,1e1\r\ntl4,.5\r\ntl5,00009\r\n',
  'semicolons and decimal commas': 'Username;Quiz 1 (/10)\r\ntl1;8,5\r\ntl2;9\r\n',
  'tabs': 'Username\tQuiz 1 (/10)\r\ntl1\t8\r\ntl2\t9\r\n',
  'old Mac line endings': 'Username,Quiz 1 (/10)\rtl1,8\rtl2,9\r',
  'a BOM and quoted fields with new lines and commas': '\uFEFF"Username","Quiz 1 (/10)","Comment Text Grade"\r\n"tl1","8","line 1\r\nline 2, with ""quotes"""\r\n',
  'headers that look like object properties': 'Username,__proto__,constructor,toString,hasOwnProperty\r\ntl1,1,2,3,4\r\n',
  'student values that look like object properties': 'Username,Email,Quiz 1\r\n__proto__,constructor,1\r\ntoString,valueOf,2\r\n',
  'HTML and script in names and values': 'Username,First Name,Last Name,<img src=x onerror=alert(1)> Text Grade\r\n<b>x</b>,<script>alert(1)</script>,"<img src=x onerror=alert(2)>",<i>hi</i>\r\n',
  'spreadsheet formulas in cells': 'Username,First Name,Quiz 1\r\n=cmd|\'/c calc\'!A1,@SUM(1),=1+1\r\n',
  'Brightspace columns of every kind': 'OrgDefinedId,Username,Last Name,First Name,Email,Quiz 1 Points Grade <Numeric MaxPoints:10 Weight:5>,Pass Points Grade <Pass/Fail MaxPoints:1>,Sel Points Grade <Selectbox>,Final Calculated Grade Numerator,Calculated Final Grade Scheme Symbol,Bonus Formula Grade,Note Text Grade,Adjusted Final Grade Numerator,End-of-Line Indicator\r\n#1,#tl1,Learner,Test,tl1@example.com,7,1,A,5,B,3,ok,1,#\r\n',
  'EX and credit marks in a Brightspace export': 'Username,Quiz 1 Points Grade <Numeric MaxPoints:10>,L1 Worksheet Points Grade <Pass/Fail MaxPoints:1>\r\ntl1,EX,✓\r\ntl2,5,EX\r\ntl3,,maybe\r\n',
  'the same student twice': 'Username,Quiz 1\r\ntl1,5\r\nTL1,6\r\n',
  'a row with only grades (no one to match)': 'Username,Last Name,Quiz 1\r\n,,9\r\n',
  'a very long cell': 'Username,Comment\r\ntl1,' + 'x'.repeat(200000) + '\r\n',
  'thousands of columns': 'Username,' + Array.from({length: 3000}, (_, i) => 'Q' + i).join(',') + '\r\ntl1,' + Array.from({length: 3000}, (_, i) => i % 11).join(',') + '\r\n',
  'a maximum of zero or less in the header': 'Username,Quiz Z (/0),Quiz N (/-5),Quiz B Points Grade <Numeric MaxPoints:0>\r\ntl1,1,2,3\r\n',
  'a name column only': 'Name,Quiz 1\r\n"Learner, Test",4\r\nFake Student,5\r\n   ,6\r\n',
};
for (const [what, text] of Object.entries(odd)) {
  for (const into of ['a class', 'an empty browser']) {
    test(`csv: ${what}, into ${into}`, () => {
      const app = open(into === 'a class' ? classData({students: 5}) : null);
      const before = JSON.stringify(app.json());
      importCSV(app, text, 'odd file.csv');
      // a preview may open: import what it offers (as clicking Import would), giving any new class a name
      if (app.dlg()) { if (app.run('S.imp') && app.run('S.imp.target') === 'new') app.run('S.imp.newName = "Odd import"'); press(app.dlg(), 'Import'); }
      if (into === 'a class') {
        // no grade that was there is lost or changed (another app's file keeps the app's values)
        const was = JSON.parse(before)[0], now = app.json().find(k => k.id === was.id);
        ok(now, 'the class is still there');
        // no grade is erased; only a Brightspace export may replace one (the side that changed last)
        const bs = /Points Grade|Text Grade/.test(text);
        for (const sid in was.g) for (const iid in was.g[sid]) { const v = now.g[sid]?.[iid]; ok(v != null && v !== '', `grade ${sid}/${iid} erased`); if (!bs) eq(v, was.g[sid][iid], `grade ${sid}/${iid}`); }
        eq(now.students.length >= was.students.length, true, 'no student removed');
      }
      healthy(app);
    });
  }
}
test('csv: values that aren\'t scores are skipped and counted, never stored', () => {
  const app = open(classData({students: 5, grades: false}));
  importCSV(app, odd['values that aren\'t scores'].replace('Quiz 1', bsHeader('Quiz 1')));
  eq(app.run('computeImportCells().bad'), 5);
  press(app.dlg(), 'Import');
  const g = app.db().classes[0].g; eq(Object.keys(g).length, 0, 'nothing stored');
});
test('csv: the same student twice in a file with different grades: the first row counts, the other is skipped, after a preview', () => {
  const app = open(classData({grades: false}));
  importCSV(app, odd['the same student twice']);
  ok(app.dlg(), 'opened for review rather than imported right away');
  ok(/repeats a student/.test(app.run('S.imp.why')), app.run('S.imp.why'));
  press(app.dlg(), 'Import');
  const c = app.db().classes[0]; eq(grade(app, 0, c.students[0].id, c.items[0].id), '5'); eq(c.students.length, 4, 'no student added');
});
test('csv: a large file (2,000 rows × 40 columns) imports in reasonable time', () => {
  const app = open(null), rows = [['Username', 'Last Name', 'First Name', ...Array.from({length: 40}, (_, i) => `Quiz ${i + 1} (/10)`)]];
  for (let r = 0; r < 2000; r++) rows.push([`tl${r}`, `Learner ${r}`, 'Test', ...Array.from({length: 40}, (_, i) => String((r + i) % 11))]);
  const t0 = Date.now(); importCSV(app, csv(rows)); press(app.dlg(), 'Import');
  const ms = Date.now() - t0; ok(ms < 15000, `took ${ms} ms`);
  eq(app.db().classes[0].students.length, 2000);
  healthy(app);
});
test('csv: the preview shows names and values escaped (no HTML from the file)', () => {
  const app = open(classData());
  importCSV(app, odd['HTML and script in names and values']);
  const html = app.dlg().el.querySelector('.dlg-b').innerHTML;
  ok(html.length > 100, 'the preview was drawn');
  ok(!/<img|<script|<b>x|<i>hi/i.test(html), 'raw HTML from the file in the preview');
});

/* ================= backups (Restore from backup) ================= */

test('backup: restoring into an empty browser gives back the same classes, history and templates', () => {
  const d = fakeHistory(classData(), 20);
  const app = open(null);
  restore(app, backupOf(d));
  press(app.dlg(), 'Restore');
  const k = app.db().classes[0], want = classData().classes[0];
  eq(JSON.stringify(k.g), JSON.stringify(want.g)); eq(k.students.length, want.students.length);
  eq(app.run('DB.hist[DB.classes[0].id].length'), 20);
  healthy(app);
});
test('backup: restoring the same backup twice changes nothing the second time', () => {
  const d = classData(); d.classes[0].emails = [{id: 'em1', at: 5, to: [d.classes[0].students[0].id], subject: 'Test', iid: null}];
  const app = open(d);
  restore(app, backupOf(d)); press(app.dlg(), 'Restore');
  const once = JSON.stringify(app.json());
  restore(app, backupOf(d)); press(app.dlg(), 'Restore');
  eq(JSON.stringify(app.json()), once);
  healthy(app);
});
test('backup: merge never removes anything and picks the newer of two different grades', () => {
  const here = classData(), c = here.classes[0], s0 = c.students[0], s1 = c.students[1], it = c.items[0];
  c.g[s0.id] = {[it.id]: '1'}; c.mod[s0.id] = {[it.id]: 100};
  c.g[s1.id] = {[it.id]: '2'}; c.mod[s1.id] = {[it.id]: 900};
  const inc = JSON.parse(JSON.stringify(here)), ic = inc.classes[0];
  ic.g[s0.id][it.id] = '8'; ic.mod[s0.id][it.id] = 500;     // backup newer: taken
  ic.g[s1.id][it.id] = '9'; ic.mod[s1.id][it.id] = 400;     // here newer: kept
  ic.students = ic.students.slice(0, 2);                      // students missing from the backup stay
  ic.items.push({id: 'newitem', name: 'Quiz 99', cat: 'Quiz', type: 'num', max: 5});
  const app = open(here);
  restore(app, backupOf(inc)); press(app.dlg(), 'Restore');
  const k = app.db().classes[0];
  eq(grade(app, 0, s0.id, it.id), '8'); eq(grade(app, 0, s1.id, it.id), '2');
  eq(k.students.length, here.classes[0].students.length); ok(k.items.some(x => x.name === 'Quiz 99'), 'new item added');
  healthy(app);
});
test('backup: replace one class, then undo', () => {
  const here = classData(), inc = classData({grades: false});
  inc.classes[0].items = inc.classes[0].items.slice(0, 1);
  const app = open(here); const before = JSON.stringify(app.json());
  restore(app, backupOf(inc));
  fire(app.dlg(), 'click', {dataset: {rm: 'replace'}});
  press(app.dlg(), 'Restore');
  eq(app.db().classes[0].items.length, 1); eq(Object.keys(app.db().classes[0].g).length, 0);
  app.msgs.find(m => m.undo).undo();
  eq(JSON.stringify(app.json()), before);
  healthy(app);
});
test('backup: replace everything keeps the settings of this browser it should', () => {
  const here = classData(); here.classes.push({...fakeData().classes[0], id: 'other', name: 'Other class'});
  const app = open(here);
  restore(app, backupOf(classData({grades: false})));
  fire(app.dlg(), 'click', {dataset: {rm: 'replace'}});
  fire(app.dlg(), 'change', {id: 'rs-all', checked: true});
  press(app.dlg(), 'Restore');
  eq(app.db().classes.length, 1, 'only the backup\'s classes');
  healthy(app);
});
test('backup: unchecking every class restores nothing', () => {
  const app = open(classData()); const before = JSON.stringify(app.json());
  restore(app, backupOf(classData({grades: false})));
  fire(app.dlg(), 'change', {dataset: {rc: 'testclass0'}, checked: false});
  eq(press(app.dlg(), 'Restore'), false, 'the dialog stays open');
  eq(JSON.stringify(app.json()), before);
});
test('backup: an automatic copy is made before restoring', () => {
  const app = open(classData());
  restore(app, backupOf(classData({grades: false}))); press(app.dlg(), 'Restore');
  ok(app.run('autoList()').some(x => x.kind === 'before'), 'a “before” copy exists');
});

/* ---- files that aren't backups ---- */
const notBackups = {
  'empty text': '', 'not JSON': 'hello', 'truncated JSON': backupOf(classData()).slice(0, 500), 'JSON null': 'null', 'a number': '42', 'a string': '"Gradebook"',
  'an array': '[1,2]', 'another app\'s JSON': '{"app":"Attendance","data":{"classes":[]}}', 'no data': '{"app":"Gradebook"}',
  'data without classes': '{"app":"Gradebook","data":{}}', 'classes not a list': '{"app":"Gradebook","data":{"classes":{"a":1}}}',
  'binary garbage': odd['binary garbage'], 'a CSV': 'Username,Quiz 1\r\ntl1,4\r\n', 'deeply nested': '{"a":'.repeat(5000) + '1' + '}'.repeat(5000),
};
for (const [what, text] of Object.entries(notBackups)) test(`backup refused: ${what}`, async () => {
  const app = open(classData()); const before = JSON.stringify(app.json());
  await restore(app, text);
  ok(app.last().warn && /isn't a Gradebook backup/.test(app.last().m), `message: ${app.last().m}`);
  eq(app.dialogs.length, 0); eq(JSON.stringify(app.json()), before);
});

/* ---- damaged backups: each part of the data replaced with junk ---- */
/* Each case takes a good backup's data and damages one part. Restoring must either be refused with a message or succeed with
   data the app can use; it must never throw. */
const damages = {
  'a class that is null, a number or text': d => { d.classes.push(null, 5, 'x', []); },
  'a class without students, items or grades': d => { d.classes.push({id: 'bare', name: 'Bare class'}); },
  'a class without an id or a name': d => { d.classes.push({students: [], items: []}); },
  'two classes with the same id': d => { d.classes.push(JSON.parse(JSON.stringify(d.classes[0]))); d.classes[1].name = 'Copy'; },
  'students and items that are null or text': d => { d.classes[0].students.push(null, 'x', 3); d.classes[0].items.push(null, 'x', 3); },
  'students and items without ids': d => { d.classes[0].students.push({first: 'No', last: 'Id'}); d.classes[0].items.push({name: 'No id', type: 'num', max: 10}); },
  'two students and two items with the same id': d => { const c = d.classes[0]; c.students.push({...c.students[0], last: 'Twin'}); c.items.push({...c.items[0], name: 'Twin item'}); },
  'students and items that are lists': d => { d.classes[0].students = {}; d.classes[0].items = 'x'; },
  'grades that are numbers, objects, lists and null': d => { const c = d.classes[0], s = c.students[0].id, i = c.items; c.g[s] = {[i[0].id]: 7, [i[1].id]: {x: 1}, [i[2].id]: [1]}; c.g.ghost = null; c.g[c.students[1].id] = 'x'; },
  'grades for students and items that don\'t exist': d => { d.classes[0].g.nobody = {noitem: '5'}; d.classes[0].mod.nobody = {noitem: 9}; },
  'notes that are text, null or odd': d => { const c = d.classes[0], s = c.students[0].id, i = c.items[0].id; c.notes = {[s]: {[i]: 'plain text'}, x: null, [c.students[1].id]: {[i]: {text: 5}}}; },
  'grading that is junk': d => { d.classes[0].grading = 'x'; },
  'grading with junk parts': d => { d.classes[0].grading = {style: 'targets', cats: 'x', cut: 5, risk: 'x', lt: 'x', pass: 7}; },
  'learning-target setup with junk parts': d => { d.classes[0].grading = {style: 'targets', cats: [null, {name: 5, weight: 'x'}], lt: {groups: 'x', targets: [], rules: {A: 'x', B: null}, combo: 'x', handout: 'x'}}; },
  'items with odd types and maximums': d => { d.classes[0].items.push({id: 'o1', name: 'Odd 1', type: 'weird', max: -5}, {id: 'o2', name: 'Odd 2', type: 'num', max: 'abc'}, {id: 'o3', name: 5, type: 'num', max: 0}, {id: 'o4', name: 'Odd 4', type: 'num', max: 1e308}); },
  'formula columns that don\'t make sense': d => { d.classes[0].items.push({id: 'f1', name: 'F1', type: 'num', max: 100, formula: '))((+'}, {id: 'f2', name: 'F2', type: 'num', max: 100, formula: '[F2] + [F1]'}, {id: 'f3', name: 'F3', type: 'num', max: 100, formula: 5}); },
  'retests that point in circles': d => { const i = d.classes[0].items; i[0].retestOf = i[1].id; i[1].retestOf = i[0].id; i[2].retestOf = i[2].id; },
  'email log entries that are junk': d => { d.classes[0].emails = [null, 'x', {id: 'e1'}, {id: 'e2', to: 'x', at: 'y'}]; },
  'history that is junk': d => { d.hist = {testclass0: [null, 'x', {t: 'abc'}, {t: 1, s: null}], nope: 5}; },
  'history in the compact saved form': d => { fakeHistory(d, 5); d.hist = boot().run('packHist')(d.hist); },
  'history that isn\'t an object': d => { d.hist = 'x'; },
  'recently deleted entries that are junk': d => { d.bin = [null, 'x', {kind: 'class', at: Date.now()}, {kind: 'class', at: Date.now(), data: {}}, {kind: 'item', at: Date.now(), data: null}, {kind: 'student', at: 'x'}]; },
  'templates that are junk': d => { d.templates = [null, 'x', 5, {id: 't1'}, {id: 't2', title: 5, body: null}]; },
  'templates that aren\'t a list': d => { d.templates = {a: 1}; },
  'settings that are junk': d => { d.me = 'abc'; d.ui = 5; d.removedStarters = 'x'; d.cur = {}; d.work = 'x'; },
  'every field null': d => { for (const k of Object.keys(d)) if (k !== 'classes') d[k] = null; },
  '__proto__ keys everywhere': d => {
    const c = d.classes[0];
    Object.assign(d, JSON.parse('{"__proto__": {"polluted": 1}}'));
    c.g = JSON.parse(`{"__proto__": {"polluted": 2}, "${c.students[0].id}": {"__proto__": {"polluted": 3}}}`);
    c.notes = JSON.parse('{"__proto__": {"polluted": 4}}'); c.grading = JSON.parse('{"__proto__": {"polluted": 5}, "lt": {"targets": {"__proto__": {"polluted": 6}}}}');
    d.me = JSON.parse('{"__proto__": {"polluted": 7}}'); d.ui = JSON.parse('{"cls": {"__proto__": {"polluted": 8}}}');
  },
  'HTML in every name': d => { const c = d.classes[0], h = '<img src=x onerror=alert(1)>'; c.name = h; c.students[0].first = h; c.students[0].last = h; c.items[0].name = h; },
  'a saved time that isn\'t a date': (d, pkg) => { pkg.savedAt = {x: 1}; },
};
for (const [what, damage] of Object.entries(damages)) {
  for (const into of ['an empty browser', 'a browser with the class']) {
    test(`backup damaged: ${what}, into ${into}`, async () => {
      const d = fakeHistory(classData(), 4), pkg = {app: 'Gradebook', format: 1, savedAt: '2026-11-01T12:00:00.000Z', data: d};
      damage(d, pkg);
      const app = open(into === 'an empty browser' ? null : classData());
      await restore(app, JSON.stringify(pkg));
      if (app.dlg()) {
        const html = app.dlg().el.querySelector('.dlg-b').innerHTML;
        ok(!/<img src=x/.test(html), 'raw HTML from the backup in the dialog');
        press(app.dlg(), 'Restore');
      } else ok(app.last().warn, 'refused with a message');
      healthy(app);
    });
  }
}

/* The same damage in this browser's own saved data (e.g. an older app version, or a restore before these checks existed):
   the app starts with it put right, not set aside as unreadable. */
for (const [what, damage] of Object.entries(damages)) {
  if (what === 'a saved time that isn\'t a date') continue;
  test(`saved data damaged: ${what}, at start`, () => {
    const d = fakeHistory(classData(), 4); damage(d, {});
    const app = open(JSON.stringify(d));
    eq(app.run('LOAD_PROBLEM'), null, 'set aside as unreadable');
    ok(app.db().classes.some(c => c.id === 'testclass0'), 'the class is there');
    healthy(app);
  });
}
test('saved data damaged: the kept entries of Recently deleted can still be restored', () => {
  const d = classData(), x = JSON.parse(JSON.stringify(d.classes[0])); x.id = 'gone'; x.name = 'Deleted class';
  d.bin = [null, {kind: 'class', at: Date.now(), data: {}}, {id: 'b1', kind: 'class', at: Date.now(), label: 'Deleted class', cid: 'gone', data: {cls: x}}];
  const app = open(d);
  eq(app.db().bin.length, 1, 'only the usable entry is kept');
  ok(app.run('restoreBin')('b1'), 'restored'); ok(app.db().classes.some(c => c.name === 'Deleted class'), 'the class is back');
  healthy(app);
});

/* ================= setup files (Share setup → Use a setup file) ================= */

/* A learning-target class's setup made by the app itself (Download setup). */
function ltSetup(app) {
  const c = app.db().classes[0];
  app.run(`(c => {
    c.grading.style = 'targets';
    c.items.push({id: 'l1w', name: 'L1 Worksheet', type: 'num', pf: true, max: 1, cat: 'Worksheet'}, {id: 'l1e', name: 'L1 Exam', type: 'num', pf: true, max: 1, cat: 'Exam'},
      {id: 'l2w', name: 'L2 Worksheet', type: 'num', pf: true, max: 1, cat: 'Worksheet'}, {id: 'ww', name: 'WeBWorK', type: 'num', max: 100, cat: 'Homework', lock: true},
      {id: 'rt', name: 'Quiz 1 retest', type: 'num', max: 10, cat: 'Quiz', retestOf: c.items[0].id}, {id: 'fx', name: 'Total', type: 'num', max: 100, formula: '[Quiz 1] + [Quiz 2]', counts: true});
    fixClass(c); c.grading.lt.ww = 'item:ww'; c.grading.lt.targets.l1.name = 'Limits'; c.grading.lt.targets.l1.group = 'Core'; c.grading.lt.handout.title = 'Tracker'; c.grading.lt.handout.link = 'https://example.com/retest-signup';
  })`)(c);
  return JSON.parse(JSON.stringify(app.run('setupPkg')(c, true)));
}
const useSetup = (app, pkg, fname = 'setup.json') => app.run('setupUseDialog')(pkg, fname);
test('setup: a setup file starts a new class with the same items and setup, and no students or grades', () => {
  const src = open(classData()); const pkg = ltSetup(src);
  ok(!JSON.stringify(pkg).includes('Learner'), 'no student in the setup file');
  const app = open(null); useSetup(app, pkg); app.dlg().el.querySelector('#su-name').value = 'From setup'; press(app.dlg(), 'Use setup');
  const k = app.db().classes[0];
  eq(k.items.length, pkg.items.length); eq(k.students.length, 0); eq(k.grading.style, 'targets');
  const rt = k.items.find(x => x.name === 'Quiz 1 retest'); eq(itemName(k, rt.retestOf), 'Quiz 1', 'the retest follows its original');
  eq(itemName(k, k.grading.lt.ww.slice(5)), 'WeBWorK', 'the WeBWorK link follows the item');
  ok(!k.items.some(x => pkg.items.some(p => p.id === x.id)), 'new ids'); eq(k.grading.lt.targets.l1.name, 'Limits');
  healthy(app);
});
const itemName = (c, id) => (c.items.find(x => x.id === id) || {}).name;
test('setup: used on a class that has students and grades, it never touches them; undo puts the setup back', () => {
  const src = open(classData()); const pkg = ltSetup(src);
  const app = open(classData()); const before = app.json()[0];
  useSetup(app, pkg); fire(app.dlg(), 'change', {name: 'su-to', value: 'this'}); press(app.dlg(), 'Use setup');
  const k = app.json()[0];
  eq(JSON.stringify(k.g), JSON.stringify(before.g)); eq(JSON.stringify(k.students), JSON.stringify(before.students));
  ok(k.items.length > before.items.length, 'missing items added'); eq(k.grading.style, 'targets');
  app.msgs.find(m => m.undo).undo();
  eq(JSON.stringify(app.json()[0].items), JSON.stringify(before.items)); eq(app.json()[0].grading.style, before.grading.style);
  healthy(app);
});
test('setup: using the same setup twice adds nothing the second time', () => {
  const src = open(classData()); const pkg = ltSetup(src);
  const app = open(classData());
  const use = () => { useSetup(app, pkg); fire(app.dlg(), 'change', {name: 'su-to', value: 'this'}); press(app.dlg(), 'Use setup'); };
  use(); const once = JSON.stringify(app.json()[0].items.map(x => x.name).sort());
  use();
  eq(JSON.stringify(app.json()[0].items.map(x => x.name).sort()), once);
  healthy(app);
});
test('setup: a setup file dropped on the page or chosen in Restore opens as a setup, not a backup', async () => {
  const src = open(classData()); const pkg = ltSetup(src);
  const app = open(null); await restore(app, JSON.stringify(pkg), 'x setup.json');
  eq(app.dlg().title, 'Use a setup file');
});
test('setup: the dialog shows names from the file escaped', () => {
  const src = open(classData()); const pkg = ltSetup(src), h = '<img src=x onerror=alert(1)>';
  pkg.name = h; pkg.items[0].name = h; pkg.grading.lt.handout.title = h; pkg.templates = [{id: 'tx', title: h, body: 'b'}];
  const app = open(classData()); useSetup(app, pkg);
  ok(!/<img src=x/.test(app.dlg().body), 'raw HTML from the file in the dialog');
  fire(app.dlg(), 'change', {name: 'su-to', value: 'this'});
  ok(!/<img src=x/.test(app.dlg().el.querySelector('#su-prev').innerHTML), 'raw HTML in the preview of changes');
});

const notSetups = {'null': null, 'a number': 5, 'text': 'x', 'a list': [], 'a backup': JSON.parse(backupOf(classData())), 'the wrong kind': {kind: 'other', items: [], grading: {}},
  'items not a list': {kind: 'gradebook-setup', items: {}, grading: {}}, 'no grading': {kind: 'gradebook-setup', items: []}, 'grading a list': {kind: 'gradebook-setup', items: [], grading: []},
  'grading text': {kind: 'gradebook-setup', items: [], grading: 'x'}};
for (const [what, pkg] of Object.entries(notSetups)) test(`setup refused: ${what}`, () => {
  const app = open(classData()); const before = JSON.stringify(app.json());
  useSetup(app, pkg);
  ok(app.last().warn && /isn't a Gradebook setup/.test(app.last().m), `message: ${app.last().m}`);
  eq(JSON.stringify(app.json()), before);
});
test('setup refused: a file that isn\'t JSON (chosen with Use a setup file)', () => {
  const app = open(classData());
  app.run('(async t => { let pkg; try { pkg = JSON.parse(t); } catch { pkg = null; } setupUseDialog(pkg, "x.json"); })')('not json');
  ok(app.last().warn, 'refused with a message');
});

const setupDamages = {
  'items that are null, numbers, text or nameless': p => { p.items.push(null, 5, 'x', {}, {name: ''}, {name: '   '}, {name: 7}); },
  'items with odd maximums and types': p => { p.items.push({name: 'M1', max: -1}, {name: 'M2', max: 'abc'}, {name: 'M3', max: 1e400}, {name: 'M4', type: 'weird'}, {name: 'M5', type: 'text', max: 5}); },
  'two items with the same id': p => { p.items.push({...p.items[0], name: 'Twin'}); },
  'retests that point nowhere, at themselves or in circles': p => { p.items.push({id: 'r1', name: 'R1', retestOf: 'r2'}, {id: 'r2', name: 'R2', retestOf: 'r1'}, {id: 'r3', name: 'R3', retestOf: 'r3'}, {id: 'r4', name: 'R4', retestOf: 'gone'}); },
  'credit items with odd parts and codes': p => { p.items.push({name: 'Odd credit', pf: true, lt: 5, part: 'weird'}, {name: 'PF text', pf: true, type: 'text'}, {name: 'Formula credit', pf: true, formula: '1'}); },
  'formulas that are junk': p => { p.items.push({name: 'F bad', formula: '))((', counts: 'yes'}, {name: 'F self', formula: '[F self]'}); },
  'grading with junk parts': p => { p.grading = {style: 'targets', cats: 'x', cut: 5, risk: 'x', lt: 'x'}; },
  'learning targets with junk parts': p => { p.grading.lt = {groups: 'x', targets: [], rules: 'x', combo: 5, handout: {title: 5, link: {}, msg: 'x', fam: 'x'}, ww: 'item:nothing'}; },
  'templates that are junk': p => { p.templates = [null, 5, {title: 'No body'}, {title: 5, body: 'x'}, {id: 'onboard', title: 'Dup', body: 'x', for: 'nobody'}]; },
  'templates that aren\'t a list': p => { p.templates = 'x'; },
  'a time and a name that are junk': p => { p.at = 'x'; p.name = {}; },
  '__proto__ keys': p => { Object.assign(p, JSON.parse('{"__proto__": {"polluted": 1}}')); p.grading = JSON.parse(JSON.stringify(p.grading).replace('{', '{"__proto__": {"polluted": 2},')); p.items.push(JSON.parse('{"name": "Proto", "__proto__": {"polluted": 3}}')); },
  'thousands of items': p => { for (let i = 0; i < 3000; i++) p.items.push({id: 'm' + i, name: 'Many ' + i, cat: 'Many', type: 'num', max: 10}); },
};
for (const [what, damage] of Object.entries(setupDamages)) {
  for (const to of ['a new class', 'the open class']) {
    test(`setup damaged: ${what}, used for ${to}`, () => {
      const src = open(classData()); const pkg = ltSetup(src); damage(pkg);
      const app = open(classData()); const before = app.json()[0];
      useSetup(app, JSON.parse(JSON.stringify(pkg)));
      if (!app.dlg()) { ok(app.last().warn, 'refused with a message'); healthy(app); return; }
      if (to === 'the open class') fire(app.dlg(), 'change', {name: 'su-to', value: 'this'});
      else app.dlg().el.querySelector('#su-name').value = 'From setup';
      app.dlg().el.querySelector('#su-tpl2').checked = true;
      press(app.dlg(), 'Use setup');
      const k = app.json().find(x => x.id === before.id);
      eq(JSON.stringify(k.g), JSON.stringify(before.g), 'grades untouched'); eq(JSON.stringify(k.students), JSON.stringify(before.students), 'students untouched');
      healthy(app);
    });
  }
}

done();
