/* Runs the app's own code (the <script> in index.html) in Node, without a browser, for tests.
   The page itself is stubbed out; storage is an in-memory Map that can be given a size limit like a browser's.
   Needs Node 18 or later (Blob, Response and CompressionStream are built in). No packages. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const SRC = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];

// anything the page would touch: every property is another stub, calls return stubs
const stub = () => new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === Symbol.iterator ? function* () {} : stub(),
  apply: () => stub(), construct: () => stub(), set: () => true,
});

/* A browser-like storage area over a Map; setItem throws like a full browser once key + value lengths pass the limit. */
function memStore(limit = Infinity, map = new Map()) {
  const size = () => [...map].reduce((t, [k, v]) => t + k.length + v.length, 0);
  return {
    map,
    getItem: k => map.has(k) ? map.get(k) : null,
    setItem(k, v) { v = String(v); const old = map.has(k) ? k.length + map.get(k).length : 0; if (size() - old + k.length + v.length > limit) throw new Error('QuotaExceededError'); map.set(k, v); },
    removeItem: k => { map.delete(k); },
    key: i => [...map.keys()][i] ?? null,
    get length() { return map.size; },
    size,
  };
}

/* Starts the app. local / session: storage areas (memStore); preview: open with ?preview.
   Timers don't run by themselves: they're collected in app.timers ([fn, ms]) for a test to run. */
function boot({local = memStore(), session = memStore(), preview = false, protocol = 'https:', pathname = '/gradebook_app/'} = {}) {
  const timers = [], toasts = [];
  const ctx = {
    console, Intl, Date, Math, JSON, Map, Set, URL, URLSearchParams, TextEncoder, TextDecoder, Uint8Array,
    Blob, Response, CompressionStream, DecompressionStream, btoa, atob, performance,
    setTimeout: (f, ms) => (timers.push([f, ms || 0]), timers.length), clearTimeout() {}, setInterval: () => 0, requestAnimationFrame: () => 0,
    navigator: {}, location: {protocol, search: preview ? '?preview' : '', pathname, href: ''},
    document: stub(), matchMedia: stub(), addEventListener() {}, removeEventListener() {},
    localStorage: local, sessionStorage: session,
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  // the stubbed page makes the first render fail part way; everything the tests use is defined before that
  try { vm.runInContext(SRC, ctx, {filename: 'index.html'}); } catch (e) { /* stubbed page */ }
  const run = code => vm.runInContext(code, ctx);
  // keep rendering and messages out of the way; toasts are recorded
  ctx.__toasts = toasts;
  run('toast = (m) => { __toasts.push(m); }; renderAll = () => {}; renderBanner = () => {}; loadUI = () => {}; setSaveState = () => {}; renderData = () => {};');
  return {ctx, run, local, session, timers, toasts};
}

/* Obviously fake data: n classes, each with students "Test Learner 1…" and items "Quiz 1…". */
function fakeData({classes = 1, students = 5, items = 4} = {}) {
  const d = {v: 1, classes: [], hist: {}, bin: [], templates: []};
  for (let c = 0; c < classes; c++) {
    const id = 'testclass' + c;
    d.classes.push({
      id, name: `Test class ${c + 1}`, created: 1, g: {}, mod: {}, notes: {}, emails: [],
      students: Array.from({length: students}, (_, s) => ({id: `${id}stu${s}`, first: 'Test', last: `Learner ${s + 1}`, email: `learner${s + 1}@example.com`, username: `tl${s + 1}`, orgId: '', dropped: false})),
      items: Array.from({length: items}, (_, i) => ({id: `${id}item${i}`, name: `Quiz ${i + 1}`, cat: 'Quiz', type: 'num', max: 10})),
    });
  }
  return d;
}

/* Complete history entries (the ordinary, in-memory form). */
function fakeHistory(d, perClass, {t0 = 1.79e12, step = 9000} = {}) {
  for (const c of d.classes) {
    const h = d.hist[c.id] ||= []; let t = t0;
    for (let n = 0; n < perClass; n++) {
      const s = c.students[n % c.students.length], it = c.items[n % c.items.length];
      h.push({t: t += step, s: s.id, i: it.id, k: 'g', a: '', z: String(n % 11), src: 'typed', sn: `${s.first} ${s.last}`, in: it.name});
    }
  }
  return d;
}

/* History with each entry's fields in a fixed order and missing fields left out, for comparing. */
const normHist = h => JSON.stringify(Object.fromEntries(Object.entries(h).sort().map(([k, v]) => [k, v.map(e => Object.fromEntries(Object.entries(e).filter(([, x]) => x !== undefined).sort()))])));

/* A tiny test runner: test(name, fn) (fn may be async; throw or call ok() to check), then done() prints a summary and sets the exit code. */
const results = [];
let current = null;
function ok(cond, msg = 'expected true') { if (!cond) throw new Error(msg); }
function eq(a, b, msg = '') { if (a !== b) throw new Error(`${msg}${msg ? ': ' : ''}got ${String(a).slice(0, 300)}, expected ${String(b).slice(0, 300)}`); }
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
async function done() {
  for (const [name, fn] of queue) {
    current = name;
    try { await fn(); results.push([name, null]); console.log('  ✓ ' + name); }
    catch (e) { results.push([name, e]); console.log('  ✗ ' + name + '\n      ' + (e && e.message || e)); }
  }
  const failed = results.filter(r => r[1]).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

module.exports = {boot, memStore, fakeData, fakeHistory, normHist, test, ok, eq, done};
