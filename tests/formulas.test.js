/* Tests for formula columns: every example in Help → Formula columns works as written, on a made-up class with items of those
   names, and gives the result the Help says it does.
   Run: node tests/formulas.test.js   (Node 18+, no packages) */
'use strict';
const {boot, test, ok, eq, done} = require('./harness');

const app = boot();
/* The examples, as Help shows them (code in <code class="fx">). */
const html = app.run('formulaHelpHTML()');
const unesc = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const examples = [...html.matchAll(/<code class="fx">([\s\S]*?)<\/code>/g)].map(m => unesc(m[1]));

/* One made-up class with every item the examples name, plus the formula columns they build on (“L1 met”, “Core met”, …). */
function exampleClass() {
  const it = (name, cat, max = 10, x = {}) => ({id: name.replace(/\W+/g, '_'), name, cat, type: 'num', max, ...x});
  const pf = name => it(name, /Exam/.test(name) ? 'Exam' : 'Worksheet', 1, {pf: true});
  const fx = (name, formula, max = null) => ({id: name.replace(/\W+/g, '_'), name, cat: '', type: max ? 'num' : 'text', max, formula});
  const items = [it('Exam 1', 'Exam', 100), it('Exam 1 Retest', 'Exam', 100), it('Exam 2', 'Exam', 100), it('Final Exam', 'Exam', 100),
    it('Quiz 1', 'Quiz'), it('Quiz 2', 'Quiz'), it('Quiz 3', 'Quiz'), it('Quiz 4', 'Quiz'), it('Lab 3', 'Lab'), it('Lab 4', 'Lab'),
    it('Homework 1', 'Homework'), it('Homework 2', 'Homework'), it('WeBWorK', 'WeBWorK', 100),
    pf('L1 Worksheet'), pf('L1 Exam'), pf('L2 Worksheet'), pf('L2 Exam'), pf('DM5 Worksheet'), pf('DM5 Exam'),
    fx('L1 met', 'ifblank([L1 Worksheet], 0) * ifblank([L1 Exam], 0)', 1), fx('L2 met', 'ifblank([L2 Worksheet], 0) * ifblank([L2 Exam], 0)', 1), fx('DM5 met', 'ifblank([DM5 Worksheet], 0) * ifblank([DM5 Exam], 0)', 1),
    fx('Core met', 'ifblank(sum([L1 met], [L2 met], [DM5 met]), 0)', 9), fx('Supplementary met', '8', 8), fx('Non-testing met', '5', 6)];
  const s = {id: 'stu', first: 'Test', last: 'Learner', username: 'tl1', email: '', orgId: '', dropped: false};
  const g = {Exam_1: '60', Exam_1_Retest: '85', Exam_2: '95', Final_Exam: '72', Quiz_1: '10', Quiz_2: '4', Quiz_3: 'EX', Quiz_4: '8', Lab_3: '9',
    Homework_1: '5', WeBWorK: '90', L1_Worksheet: '1', L1_Exam: '1', L2_Worksheet: '1', L2_Exam: '0', DM5_Worksheet: '1', DM5_Exam: '1'};
  return {id: 'ex', name: 'Example class', students: [s], items, g: {stu: g}};
}
const c = app.run('fixClass')(exampleClass());
app.run('x => DB.classes.push(x)')(c);
/* What a formula gives for the student (as the grid shows it), with the given Out of; throws with the formula's own error. */
const value = (formula, max = null, name = 'Under test') => {
  const it = {id: 'under_test', name, cat: '', type: max ? 'num' : 'text', max, formula};
  c.items.push(it); app.run('FGEN++');
  try { const F = app.run('fstate')(c).f.get(it.id); if (F.err) throw new Error(F.err); return app.run('getG')(c, 'stu', it.id); }
  finally { c.items.pop(); app.run('FGEN++'); }
};

test('help: there are examples for both kinds of class', () => ok(examples.length >= 12, `${examples.length} examples`));
for (const f of examples.filter(x => !x.includes('[Syllabus letter]'))) test(`help example works: ${f.length > 70 ? f.slice(0, 70) + '…' : f}`, () => {
  const v = value(f, /^(if|letter)\(/.test(f) ? null : 100);
  ok(v !== '' && v != null, 'blank result');
});
// what the Help says each one gives, for this student
const want = {
  'max([Exam 1], [Exam 1 Retest])': '85', 'sum([Quiz])': '22', 'avg(droplowest(2, pct([Quiz])))': '100', 'avg(ifnot([Quiz], 0))': '5.5',
  'min(100, [Exam 2] * 1.1)': '100', 'ifblank([Lab 3], 0) + ifblank([Lab 4], 0)': '9', 'count([Homework])': '1', 'round(pct([Final Exam]), 0)': '72',
  'if(pct([Final Exam]) >= 70, "passed", "below 70")': 'passed', 'ifblank([L1 Worksheet], 0) * ifblank([L1 Exam], 0)': '1',
  'ifblank(sum([L1 met], [L2 met], [DM5 met]), 0)': '2',
};
for (const [f, v] of Object.entries(want)) test(`help example gives what it says: ${f}`, () => {
  ok(examples.includes(f), 'no longer in Help'); eq(value(f, /^if\(/.test(f) ? null : 100), v);
});
test('help example: the syllabus letter (Core 2 of 9 misses A–C; Core + Supplementary 10 and WeBWorK 90 make a D)', () => {
  const f = examples.find(x => x.startsWith('if(([Core met] >= 9)')); ok(f, 'in Help');
  eq(value(f), 'D');
});
test('help example: the check against the app compares letters', () => {
  const f = examples.find(x => x.includes('[Syllabus letter]')); ok(f, 'in Help');
  c.items.push({id: 'syl', name: 'Syllabus letter', cat: '', type: 'text', max: null, formula: 'letter([Course grade])'});
  try { eq(value(f, null, 'Check'), 'yes'); } finally { c.items.pop(); }
});
test('help: comparisons multiplied act as “and”, added as “or”', () => {
  eq(value('([Exam 1] >= 70) * ([Exam 2] >= 70)', 1), '0'); eq(value('([Exam 1] >= 70) + ([Exam 2] >= 70) >= 1', 1), '1');
});

done();
