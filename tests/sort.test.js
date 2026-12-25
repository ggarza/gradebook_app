/* Tests for sorting by Course: in a targets class by letter, then targets met; in a weighted class by percentage.
   Run: node tests/sort.test.js   (Node 18+, no packages) */
'use strict';
const {boot, test, eq, done} = require('./harness');

const app = boot();
/* marks: {student: how many of the 4 targets are met} (null = no marks at all). */
function targetsClass(marks) {
  const items = [1, 2, 3, 4].map(n => ({id: 'x' + n, name: `L${n} Exam`, cat: 'Exam', type: 'num', max: 1, pf: true, lt: 'L' + n}));
  const students = Object.keys(marks).map(id => ({id, first: 'Test', last: 'Learner ' + id, username: id, email: '', orgId: '', dropped: false}));
  const g = Object.fromEntries(Object.entries(marks).filter(([, n]) => n != null).map(([id, n]) => [id, Object.fromEntries(items.map((it, i) => [it.id, i < n ? '1' : '0']))]));
  const rule = n => ({min: {Core: n}, combo: '', ww: ''});
  return app.run('fixClass')({id: 'lt', name: 'Test targets', students, items, g, grading: {style: 'targets', pass: 'C',
    lt: {groups: ['Core'], targets: Object.fromEntries(items.map(it => [app.run('ltKey')(it.lt), {group: 'Core'}])), rules: {A: rule(4), B: rule(3), C: rule(3), D: rule(3)}, combo: [], ww: ''}}});
}
const order = (c, dir) => app.run(`(c, dir) => { S.CG = computeCourse(c); return c.students.map(s => s.id).sort((a, b) => cmpBy(c, 'course', {id: a}, {id: b}, c.items) * dir).join(' '); }`)(c, dir);

test('targets class: letter first, then targets met', () => {
  const c = targetsClass({p: 2, q: 0, r: 4, s: 1, t: 3});
  eq(app.run('c => { const G = computeCourse(c); return c.students.map(s => G.res.get(s.id).lt.letter + G.res.get(s.id).lt.cnt.Core.met).join(" "); }')(c), 'F2 F0 A4 F1 B3', 'letters');
  eq(order(c, 1), 'q s p t r', 'ascending');
  eq(order(c, -1), 'r t p s q', 'descending');
});
test('targets class: a better letter beats more targets met, and no letter is lowest', () => {
  const v = app.run(`(l, met) => courseSortVal({grading: {lt: {groups: ['Core']}}}, {pct: 0, lt: {letter: l, cnt: {Core: {met}}}})`);
  eq(v('D', 1) > v('F', 20), true, 'D over F');
  eq(v('A', 1) > v('B', 20), true, 'A over B');
  eq(v(null, 0), null, 'no letter');
});
test('weighted class: by percentage', () => {
  const v = app.run('r => courseSortVal({}, r)');
  eq(v({pct: 81.5}), 81.5); eq(v({pct: null}), null); eq(v(undefined), null);
});
test('weighted class: percentage order is also letter order, whatever the cutoffs', () => {
  for (const cut of [{A: 90, B: 80, C: 70, D: 60}, {A: 92.5, B: 80, C: 80, D: 50}, {A: 85, B: 90, C: 70, D: 75}]) {
    const ranks = app.run(`cut => Array.from({length: 1101}, (_, i) => letterRank(letterFor({grading: {cut}}, i / 10)))`)(cut);
    eq(ranks.every((r, i) => !i || r <= ranks[i - 1]), true, JSON.stringify(cut));
  }
});
done();
