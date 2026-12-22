/* Tests for email templates: the starter templates reaching saved data from before they existed, and the learning-target retest
   placeholders ({retests}, {coreretests}) and Item choices (Exams to retest, Core exams to retest) on a made-up class.
   Run: node tests/emails.test.js   (Node 18+, no packages) */
'use strict';
const {boot, memStore, fakeData, test, ok, eq, done} = require('./harness');
const KEY = 'gradebook-v1';

/* Saved data as the app kept it before the "Retest on learning targets" starter (template version 7). */
function oldSave(extra = {}) {
  const app = boot(); const st = app.run('STARTERS').filter(t => t.id !== 'st-25');
  return {...fakeData(), templates: JSON.parse(JSON.stringify(st)), removedStarters: [], tplVersion: 7, ...extra};
}
const start = d => { const local = memStore(); local.setItem(KEY, JSON.stringify(d)); return {app: boot({local}), local}; };
const flush = app => { for (const [f] of app.timers.splice(0)) try { f(); } catch {} };

test('templates: saved data from before gets the new retest starter once', () => {
  const {app, local} = start(oldSave());
  const ids = app.run('DB.templates.map(t => t.id)');
  ok(ids.includes('st-25'), 'added'); eq(ids.filter(x => x === 'st-25').length, 1, 'once');
  eq(app.run('DB.tplVersion'), app.run('TPL_VERSION'), 'version');
  app.run('save()'); flush(app);
  const again = boot({local}); eq(again.run('DB.templates.filter(t => t.id === "st-25").length'), 1, 'not added again after a restart');
});
test('templates: a starter you removed stays removed', () => {
  const {app} = start(oldSave({removedStarters: ['st-25']}));
  ok(!app.run('DB.templates.some(t => t.id === "st-25")'), 'not brought back');
});
test('templates: your own edits to other starters are kept', () => {
  const d = oldSave(); d.templates.find(t => t.id === 'st-21').body = 'My own wording {coreretests}';
  const {app} = start(d);
  eq(app.run('DB.templates.find(t => t.id === "st-21").body'), 'My own wording {coreretests}');
});
test('templates: the new starter is for learning-target classes and uses only known placeholders', () => {
  const app = boot(); const t = app.run('STARTERS.find(t => t.id === "st-25")');
  eq(app.run('tplFor')(t), 'targets');
  const known = new Set(app.run('PH'));
  for (const m of (t.subject + t.body).matchAll(/\{(\w+)\}/g)) ok(known.has(m[1]), `unknown {${m[1]}}`);
  ok(/\{retests\}/.test(t.body) && /\{retestlink\}/.test(t.body), 'lists the targets and the sign-up link');
});

/* A made-up learning-target class: Core L1, L2, L3, Supplementary S1, S2, Non-testing N1 (worksheet only). */
function ltClass(app) {
  const pf = name => ({id: name.replace(/\W+/g, '_'), name, cat: /Exam/.test(name) ? 'Exam' : 'Worksheet', type: 'num', max: 1, pf: true});
  const names = ['L1', 'L2', 'L3', 'S1', 'S2'].flatMap(k => [`${k} Worksheet`, `${k} Exam`]).concat(['N1 Worksheet']);
  const stu = (id, last) => ({id, first: 'Test', last, username: id, email: `${id}@example.com`, orgId: '', dropped: false});
  const c = app.run('fixClass')({id: 'lt', name: 'Test targets class', students: [stu('a', 'Learner A'), stu('b', 'Learner B'), stu('c', 'Learner C')], items: names.map(pf),
    g: {
      a: {L1_Worksheet: '1', L1_Exam: '1', L2_Worksheet: '1', L2_Exam: '0', L3_Worksheet: '1', S1_Worksheet: '1', S1_Exam: '0', S2_Exam: 'EX', N1_Worksheet: '0'},
      b: {L1_Exam: '1', L2_Exam: '1', L3_Exam: '1', S1_Exam: '1', S2_Exam: '1'},
      c: {L1_Exam: '1', L2_Exam: '1', S1_Exam: '1'}}});
  c.grading.style = 'targets'; c.grading.lt.groups = ['Core', 'Supplementary', 'Non-testing'];
  for (const [k, g] of [['l1', 'Core'], ['l2', 'Core'], ['l3', 'Core'], ['s1', 'Supplementary'], ['s2', 'Supplementary'], ['n1', 'Non-testing']]) c.grading.lt.targets[k] = {group: g, name: '', desc: ''};
  c.grading.lt.targets.l2.name = 'Limits graphically';
  app.run('x => { DB.classes.push(x); DB.cur = x.id; }')(c);
  return c;
}
const fill = (app, c, sid, str, iid = 'rt') => app.run('(c, sid, str, iid) => fillOne(str, c, c.students.find(s => s.id === sid), {iid}, computeCourse(c))')(c, sid, str, iid);

test('{retests}: every target with no exam credit, from any group, Core ones marked * with the note', () => {
  const app = boot(); const c = ltClass(app);
  // A: L2 exam ✗ (Core), L3 exam not taken though given (Core), S1 ✗ (Supplementary); S2 excused, N1 has no exam, L1 has credit
  eq(fill(app, c, 'a', 'Retest: {retests}'), 'Retest:\n- L2*: Limits graphically (exam: no credit)\n- L3* (exam: not taken)\n- S1 (exam: no credit)\n(* marks a Core learning target.)');
});
test('{retests}: Core targets come first, then the other groups in order, whatever the item order', () => {
  const app = boot(); const c = ltClass(app);
  // put the Supplementary items first in the class
  c.items.sort((a, b) => (a.name[0] === 'S' ? 0 : 1) - (b.name[0] === 'S' ? 0 : 1));
  c.grading.lt.groups = ['Supplementary', 'Core', 'Non-testing'];
  eq(fill(app, c, 'a', '{retests}'), '\n- L2*: Limits graphically (exam: no credit)\n- L3* (exam: not taken)\n- S1 (exam: no credit)\n(* marks a Core learning target.)', 'Core first');
});
test('{retests}: with no Core target listed there is no note', () => {
  const app = boot(); const c = ltClass(app);
  app.run('c => { c.g.c.L3_Exam = "1"; }')(c);
  eq(fill(app, c, 'c', '{retests}'), '\n- S2 (exam: not taken)');
});
test('{worksheets} marks Core targets with the note; {coreworksheets} has no marks', () => {
  const app = boot(); const c = ltClass(app);
  // B has no worksheets; L1 has been given (A turned it in), and the others too
  const ws = fill(app, c, 'b', '{worksheets}', 'ws');
  ok(/^\n- L1\* worksheet\n/.test(ws), ws); ok(/\n- S1 worksheet/.test(ws), ws); ok(!/S1\*/.test(ws), 'no star on Supplementary');
  ok(ws.endsWith('\n(* marks a Core learning target.)'), 'note at the end');
  const core = fill(app, c, 'b', '{coreworksheets}', 'wscore');
  ok(core.includes('- L1 worksheet') && !core.includes('*'), core);
});
test('{unmet}: Core codes marked, with a short note; "none" when nothing is unmet', () => {
  const app = boot(); const c = ltClass(app);
  const u = fill(app, c, 'a', 'Not met: {unmet}', 'rt');
  ok(/L2\* Limits graphically/.test(u) && /\bS1\b(?!\*)/.test(u), u);
  ok(u.endsWith(' (* marks a Core learning target)'), u);
  app.run('c => { for (const it of c.items) c.g.a[it.id] = "1"; }')(c);
  eq(fill(app, c, 'a', 'Not met: {unmet}', 'rt'), 'Not met: none');
});
test('{coreretests} still lists only Core targets', () => {
  const app = boot(); const c = ltClass(app);
  eq(fill(app, c, 'a', 'Core: {coreretests}', 'rtcore'), 'Core:\n- L2: Limits graphically (exam: no credit)\n- L3 (exam: not taken)');
});
test('{retests}: an exam nobody has taken yet is not listed; with nothing to retest the line is left out', () => {
  const app = boot(); const c = ltClass(app);
  eq(fill(app, c, 'b', 'Hi\n{retests}\nBye'), 'Hi\nBye', 'everything has credit');
  // C hasn't taken L3 or S2, which others have: listed as not taken
  eq(fill(app, c, 'c', '{retests}'), '\n- L3* (exam: not taken)\n- S2 (exam: not taken)\n(* marks a Core learning target.)');
});
test('Item: Exams to retest counts every group; Core exams to retest only Core', () => {
  const app = boot(); const c = ltClass(app);
  const count = (sid, id) => app.run('(c, sid, id) => emCountList(c, c.students.find(s => s.id === sid), id, computeCourse(c)).length')(c, sid, id);
  eq(count('a', 'rt'), 3); eq(count('a', 'rtcore'), 2); eq(count('b', 'rt'), 0); eq(count('c', 'rt'), 2);
  eq(app.run('c => emItem(c, {iid: "rt"})')(c).name, 'Exams to retest');
});
test('{retests} in a weighted class: blank, so its line is left out', () => {
  const app = boot(); const d = fakeData(); const c = app.run('fixClass')(d.classes[0]); app.run('x => DB.classes.push(x)')(c);
  eq(app.run('c => emItem(c, {iid: "rt"})')(c), null, 'no such Item choice');
  eq(fill(app, c, c.students[0].id, 'A\n{retests}\nB', 'missing'), 'A\nB');
});

/* ---------------- {retest} renamed {retestlink} ---------------- */
test('rename: saved templates, the draft and deleted templates get {retestlink}; {retests} and other text are left alone', () => {
  const d = oldSave({tplVersion: 8});
  const mine = {id: 'own1', title: 'Mine', subject: 'Sign up {RETEST}', body: 'Link: {retest}\nTargets: {retests}\nAlready {retestlink}'};
  d.templates.push(mine);
  d.work = {tpl: 'own1', title: 'Mine', subject: 'x', body: 'Draft {retest}'};
  d.bin = [{id: 'b1', kind: 'template', at: Date.now(), data: {t: {id: 'gone', title: 'Gone', subject: '', body: 'Old {retest}'}}}];
  const {app, local} = start(d);
  const t = app.run('DB.templates.find(t => t.id === "own1")');
  eq(t.subject, 'Sign up {retestlink}'); eq(t.body, 'Link: {retestlink}\nTargets: {retests}\nAlready {retestlink}');
  eq(app.run('DB.work.body'), 'Draft {retestlink}'); eq(app.run('DB.bin[0].data.t.body'), 'Old {retestlink}');
  ok(!app.run('DB.templates.some(t => /\\{retest\\}/i.test(t.subject + t.body))'), 'no {retest} left in any template');
  app.run('save()'); flush(app);
  eq(boot({local}).run('DB.templates.find(t => t.id === "own1").body'), t.body, 'same after a restart');
});
test('rename: done once, so a later {retest} you type is not rewritten behind your back', () => {
  const {app, local} = start(oldSave());
  app.run('DB.templates[0].body += "\\n{retest}"; save()'); flush(app);
  ok(/\{retest\}$/.test(boot({local}).run('DB.templates[0].body')), 'left as typed');
});
test('rename: the starters use {retestlink}, and an unedited old starter still counts as unedited', () => {
  const app = boot();
  ok(!app.run('STARTERS.some(t => /\\{retest\\}/i.test(t.subject + t.body))'), 'no starter uses {retest}');
  ok(app.run('STARTERS.filter(t => /\\{retestlink\\}/.test(t.body)).length') >= 5, 'the retest starters have the link');
  const d = oldSave(); for (const t of d.templates) t.body = t.body.replace(/\{retestlink\}/g, '{retest}');
  const b = start(d).app;
  eq(b.run('DB.templates.filter(t => starterEdited(t)).length'), 0, 'old copies match the starters after loading');
});
test('rename: a setup file with {retest} in a template brings it as {retestlink}', () => {
  const app = boot();
  const P = app.run('setupRead')({kind: app.run('SETUP_KIND'), v: 1, name: 'Shared', items: [{id: 'q', name: 'Quiz 1', type: 'num', max: 10}], grading: {},
    templates: [{id: 'x', title: 'T', subject: '{retest}', body: 'Sign up: {retest} for {retests}'}]});
  eq(P.templates[0].subject, '{retestlink}'); eq(P.templates[0].body, 'Sign up: {retestlink} for {retests}');
});
test('{retestlink} fills with the class\'s link; without one its line is left out', () => {
  const app = boot(); const c = ltClass(app);
  c.grading.lt.handout.link = 'https://example.com/retest-signup';
  eq(fill(app, c, 'a', 'A\nSign up: {retestlink}\nB'), 'A\nSign up: https://example.com/retest-signup\nB');
  c.grading.lt.handout.link = '';
  eq(fill(app, c, 'a', 'A\nSign up: {retestlink}\nB'), 'A\nB');
});

/* ---------------- Item: Course grade (learning-target classes) ---------------- */
/* The class's results, with each student's letter so far set by the test. */
function withLetters(app, c, letters) {
  const CG = app.run('computeCourse')(c);
  for (const [sid, l] of Object.entries(letters)) { const r = CG.res.get(sid); r.lt.letter = l; r.letter = l || '—'; }
  return CG;
}
test('Course grade: an Item choice in a targets class only', () => {
  const app = boot(); const c = ltClass(app);
  eq(app.run('c => emItem(c, {iid: "course"})')(c).name, 'Course grade');
  const w = app.run('fixClass')(fakeData().classes[0]);
  eq(app.run('c => emItem(c, {iid: "course"})')(w), null, 'not in a weighted class (it has Course grade below N%)');
});
test('Course grade: Below C lists D and F, not A, B, C or no grade yet; No course grade yet lists the rest', () => {
  const app = boot(); const c = ltClass(app);
  c.students.push({id: 'd', first: 'Test', last: 'Learner D', username: 'd', email: '', orgId: '', dropped: false},
    {id: 'e', first: 'Test', last: 'Learner E', username: 'e', email: '', orgId: '', dropped: false},
    {id: 'f', first: 'Test', last: 'Learner F', username: 'f', email: '', orgId: '', dropped: true});
  const CG = withLetters(app, c, {a: 'A', b: 'C', c: 'D', d: 'F', e: '', f: 'F'});
  const groups = E => app.run('(c, E, CG) => { const G = emGroups(c, E, CG); return {below: G.below.map(s => s.id), missing: G.missing.map(s => s.id)}; }')(c, E, CG);
  let G = groups({iid: 'course', letter: 'C'});
  eq(G.below.join(), 'c,d', 'below C (a dropped student is left out)'); eq(G.missing.join(), 'e', 'no course grade yet');
  eq(groups({iid: 'course', letter: 'A'}).below.join(), 'b,c,d', 'below A');
  eq(groups({iid: 'course', letter: 'D'}).below.join(), 'd', 'below D: F only');
});
test('Course grade: Below starts at the passing letter, and a bad saved letter is fixed', () => {
  const app = boot(); const c = ltClass(app); c.grading.pass = 'B';
  app.run('c => { DB.ui.cls[c.id] = {em: {letter: "Z"}}; }')(c);
  eq(app.run('c => emState(c).letter')(c), 'B');
});
test('Course grade: {item} and {score} give the name and the letter so far', () => {
  const app = boot(); const c = ltClass(app); const CG = withLetters(app, c, {a: 'D'});
  eq(app.run('(c, CG) => fillOne("{item}: {score}", c, c.students[0], {iid: "course"}, CG)')(c, CG), 'Course grade: D');
});

/* ---------------- Recipients: Sort ---------------- */
const order = (app, c, E, CG, it) => app.run('(c, E, CG, it) => emSorted(c, E, CG, it, c.students.filter(s => !s.dropped), nameCmp(gridNameSort())).map(s => s.id).join()')(c, E, CG, it);
test('Sort: by name by default and for an unknown saved value', () => {
  const app = boot(); const c = ltClass(app); const CG = app.run('computeCourse')(c);
  eq(order(app, c, {}, CG, null), 'a,b,c'); eq(order(app, c, {sort: 'nonsense'}, CG, null), 'a,b,c');
});
test('Sort: a count, fewest or most first', () => {
  const app = boot(); const c = ltClass(app); const CG = app.run('computeCourse')(c); const it = app.run('c => emItem(c, {iid: "rt"})')(c);
  // exams to retest: A 3, B 0, C 2
  eq(order(app, c, {sort: 'item:asc'}, CG, it), 'b,c,a'); eq(order(app, c, {sort: 'item:desc'}, CG, it), 'a,c,b');
});
test('Sort: a credit item puts no credit first, blanks last both ways', () => {
  const app = boot(); const c = ltClass(app); const CG = app.run('computeCourse')(c); const it = app.run('c => c.items.find(i => i.name === "S1 Exam")')(c);
  app.run('c => { delete c.g.a.S1_Exam; c.g.c.S1_Exam = "0"; }')(c);   // A blank (first by name), B ✓, C ✗
  eq(order(app, c, {sort: 'item:asc'}, CG, it), 'c,b,a'); eq(order(app, c, {sort: 'item:desc'}, CG, it), 'b,c,a');
});
test('Sort: course grade by letter, then targets met; no letter last', () => {
  const app = boot(); const c = ltClass(app);
  c.students.push({id: 'd', first: 'Test', last: 'Learner D', username: 'd', email: '', orgId: '', dropped: false});
  // B has every exam but no worksheets, so 0 met; A has L1 met
  const CG = withLetters(app, c, {a: 'C', b: 'C', c: 'F', d: ''});
  const met = sid => app.run('(CG, sid) => Object.values(CG.res.get(sid).lt.cnt).reduce((t, x) => t + x.met, 0)')(CG, sid);
  eq(met('a'), 1, 'A met'); eq(met('b'), 0, 'B met');
  eq(order(app, c, {sort: 'course:asc'}, CG, null), 'c,b,a,d', 'lowest first');
  eq(order(app, c, {sort: 'course:desc'}, CG, null), 'a,b,c,d', 'highest first');
  const it = app.run('c => emItem(c, {iid: "course"})')(c);
  eq(order(app, c, {sort: 'item:asc'}, CG, it), 'c,b,a,d', 'Item: Course grade sorts the same way');
});
test('Sort: points items lowest first with blanks last, in a weighted class', () => {
  const app = boot(); const d = fakeData({students: 4}); const c = app.run('fixClass')(d.classes[0]);
  app.run('x => { DB.classes.push(x); DB.cur = x.id; }')(c);
  const ids = c.students.map(s => s.id), q = c.items[0].id;
  app.run('(c, ids, q) => { c.g[ids[0]] = {[q]: "9"}; c.g[ids[1]] = {[q]: "4"}; c.g[ids[3]] = {[q]: "7"}; }')(c, ids, q);
  const CG = app.run('computeCourse')(c);
  const o = (E) => app.run('(c, E, CG) => emSorted(c, E, CG, c.items[0], c.students, nameCmp(gridNameSort())).map(s => s.last).join()')(c, E, CG);
  eq(o({sort: 'item:asc'}), 'Learner 2,Learner 4,Learner 1,Learner 3'); eq(o({sort: 'item:desc'}), 'Learner 1,Learner 4,Learner 2,Learner 3');
});

done();
