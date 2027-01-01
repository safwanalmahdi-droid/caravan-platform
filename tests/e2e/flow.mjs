// اختبار شامل للمنصة على المحاكي (Auth + Firestore + Hosting)، لا يمس قاعدة البيانات الحقيقية.
import { chromium } from 'playwright';
import fs from 'node:fs';

const OUT = process.env.E2E_OUT || 'e2e-out';
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://127.0.0.1:5000/app/';
const LOG = { steps: [], errors: [], dumps: {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let shotN = 0;

const cfgSrc = fs.readFileSync('public/firebase-config.js', 'utf8')
  .replace(/projectId:\s*"[^"]+"/, 'projectId: "demo-caravan"')
  .replace(/authDomain:\s*"[^"]+"/, 'authDomain: "127.0.0.1"') + `
;(function(){const i=firebase.initializeApp.bind(firebase);firebase.initializeApp=function(c){const a=i(c);
 firebase.auth().useEmulator('http://127.0.0.1:9099',{disableWarnings:true});firebase.firestore().useEmulator('127.0.0.1',8080);return a}})();`;

const browser = await chromium.launch();

async function actor(name, { mobile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'ar' } : { viewport: { width: 1280, height: 900 }, locale: 'ar' });
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'application/javascript', body: cfgSrc }));
  const page = await ctx.newPage();
  page.on('pageerror', e => LOG.errors.push({ who: name, kind: 'pageerror', msg: String(e.stack || e).slice(0, 800), url: page.url() }));
  page.on('console', m => { if (m.type() === 'error') LOG.errors.push({ who: name, kind: 'console', msg: m.text().slice(0, 600), url: page.url() }) });
  page.on('dialog', d => d.accept());
  return { name, ctx, page };
}

async function settle(page, ms = 1800) { await page.waitForLoadState('domcontentloaded'); await sleep(ms); }

async function shot(a, label) {
  const f = `${String(++shotN).padStart(3, '0')}-${a.name}-${label}.jpg`.replace(/[^\w.\-]/g, '_');
  try { await a.page.screenshot({ path: `${OUT}/${f}`, fullPage: true, type: 'jpeg', quality: 55 }); } catch (e) { }
  return f;
}

async function dump(a, label) {
  const d = await a.page.evaluate(() => {
    const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const acts = [...document.querySelectorAll('[data-a]')].filter(vis).map(e => ({ a: e.dataset.a, k: e.dataset.k || e.dataset.v || e.dataset.h || '', t: (e.innerText || e.value || e.getAttribute('aria-label') || '').trim().slice(0, 50) }));
    const forms = [...document.querySelectorAll('form[id]')].map(f => f.id);
    const inputs = [...document.querySelectorAll('input,select,textarea')].filter(vis).map(e => ({ id: e.id, type: e.type, ph: e.placeholder || '' }));
    const text = (document.getElementById('app') || document.body).innerText.replace(/\s+\n/g, '\n').slice(0, 2500);
    return { hash: location.hash, acts, forms, inputs, text };
  });
  LOG.dumps[`${a.name}:${label}`] = d;
  return d;
}

async function step(name, fn) {
  const t = Date.now();
  try { await fn(); LOG.steps.push({ name, ok: true, ms: Date.now() - t }); console.log('✓', name); }
  catch (e) { LOG.steps.push({ name, ok: false, ms: Date.now() - t, err: String(e && e.stack || e).slice(0, 900) }); console.log('✗', name, String(e).slice(0, 300)); }
}

async function googleIn(a, email, displayName) {
  await a.page.goto(BASE + '#team'); await settle(a.page, 2500);
  await a.page.evaluate(async ([email, displayName]) => {
    const tok = JSON.stringify({ sub: 'g_' + email.replace(/\W/g, ''), email, email_verified: true, name: displayName });
    const cred = firebase.auth.GoogleAuthProvider.credential(tok);
    const cur = firebase.auth().currentUser;
    if (cur && cur.isAnonymous) { try { await cur.linkWithCredential(cred); return } catch (e) { } }
    await firebase.auth().signInWithCredential(cred);
  }, [email, displayName]);
  try { await a.page.evaluate(n => localStorage.setItem('teamName', n), displayName); } catch (e) { }
  await a.page.goto(BASE + '#home'); await a.page.reload(); await settle(a.page, 3000);
}

const clickA = async (a, act, k, opts = {}) => {
  const sel = k != null ? `[data-a="${act}"][data-k="${k}"]` : `[data-a="${act}"]`;
  const loc = a.page.locator(sel).filter({ visible: true }).first();
  try { await loc.click({ timeout: opts.timeout || 4000 }); }
  catch (e) { await loc.evaluate(el => el.click()); LOG.steps.push({ name: `نقرة مباشرة (العنصر مغطى): ${a.name} ${act}`, ok: true, ms: 0, note: String(e).slice(0, 200) }); }
  await settle(a.page, opts.wait || 1500);
};

let C = null;
const owner = await actor('owner');

await step('دخول المالك بحساب Google', async () => {
  await googleIn(owner, 'safwan.almahdi@gmail.com', 'صفوان (اختبار)');
  await shot(owner, 'home'); const d = await dump(owner, 'home');
  if (!d.forms.includes('newC')) throw new Error('نموذج إنشاء الدفعة غير ظاهر للمالك');
});

await step('إنشاء دفعة بمجموعة واحدة', async () => {
  await owner.page.fill('#cName', 'دفعة الاختبار الشامل');
  await owner.page.fill('#cTables', '1');
  await owner.page.locator('#newC button').click();
  await owner.page.waitForFunction(() => /^#a-[A-Z0-9]{5}$/.test(location.hash), null, { timeout: 15000 });
  C = (await owner.page.evaluate(() => location.hash)).slice(3);
  await settle(owner.page, 2500); await shot(owner, 'admin'); await dump(owner, 'admin');
});

await step('تبويبات لوحة الدفعة', async () => {
  const tabs = await owner.page.$$eval('[data-a="adt"]', b => b.map(x => x.dataset.k));
  for (const k of tabs) { await clickA(owner, 'adt', k, { wait: 1800 }); await shot(owner, 'adt-' + k); await dump(owner, 'adt-' + k); }
  await clickA(owner, 'adt', 'set', { wait: 1500 }); for (const k of ['team', 'gen', 'pre', 'day', 'fu']) { await clickA(owner, 'setT', k, { wait: 1500 }); await shot(owner, 'set-' + k); }
  { let found = false; for (const k of ['gen', 'team', 'pre', 'day', 'fu']) { await clickA(owner, 'setT', k, { wait: 1200 }); if (await owner.page.locator('[data-a="setSec"][data-v="pv"]').count()) { found = true; await owner.page.locator('[data-a="setSec"][data-v="pv"]').first().click(); await settle(owner.page, 1500); await shot(owner, 'set-sector'); break; } }
    LOG.steps.push({ name: 'اختيار قطاع الدفعة (خاص)', ok: found, ms: 0 }); }
});

for (const [k, h] of [['fac', '#f-'], ['obs', '#o-'], ['coord', '#k-'], ['vis', '#v-']]) {
  await step('شاشة ' + k + ' للمالك', async () => {
    await owner.page.goto(BASE + h + C); await settle(owner.page, 2500); await shot(owner, k); await dump(owner, k);
  });
}


// تعبئة عامة لكل حقل ظاهر فارغ
async function autofill(a, seed) {
  return a.page.evaluate(seed => {
    const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.disabled; };
    const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    let n = 0;
    for (const el of document.querySelectorAll('#app input, #app select, #app textarea')) {
      if (!vis(el)) continue;
      if (el.type === 'checkbox' || el.type === 'radio') { if (!el.checked && (el.type === 'checkbox' || !document.querySelector(`input[name="${el.name}"]:checked`))) { el.click(); n++; } continue; }
      if (el.value) continue;
      if (el.tagName === 'SELECT') { const o = [...el.options].find(o => o.value); if (o) { set(el, o.value); n++; } continue; }
      const id = (el.id || '') + ' ' + (el.type || '');
      let v = 'نص تجريبي ' + seed;
      if (/mail/i.test(id)) v = `p${seed}@example.com`;
      else if (/tel|phone|mob|jw/i.test(id)) v = '05' + String(10000000 + seed * 1111111).slice(0, 8);
      else if (el.type === 'number') v = String(Math.max(+el.min || 1, 3));
      else if (el.type === 'date') v = '2026-12-28';
      else if (/name|nm/i.test(id)) v = ['أحمد محمد العتيبي','خالد سعد القحطاني','فهد عبدالله الدوسري','سلمان ناصر الشهري','ماجد علي الزهراني','عمر يوسف الغامدي'][seed % 6];
      set(el, v); n++;
    }
    return n;
  }, seed);
}
const actsOf = a => a.page.$$eval('[data-a]', b => b.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.disabled }).map(e => ({ a: e.dataset.a, k: e.dataset.k || '', v: e.dataset.v || '', t: (e.innerText || '').trim().slice(0, 40) })));
const clickText = async (a, re, wait = 1500) => { const loc = a.page.locator('#app button, #app a').filter({ hasText: re }).filter({ visible: true }).first(); await loc.click({ timeout: 6000 }); await settle(a.page, wait); };

// المالك يفتح مرحلة التسجيل والقبلي ويوم الورشة يدوياً من «إدارة المراحل»
await step('فتح المراحل من إدارة المراحل', async () => {
  await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 2500);
  await clickA(owner, 'adt', 'jrn', { wait: 2000 }); await owner.page.evaluate(async c => { await firebase.firestore().doc('cfg/' + c).update({ closeMin: 4, disc: 1 }) }, C).catch(() => {}); await shot(owner, 'stg-before'); await dump(owner, 'stg-before');
  for (const k of ['reg', 'pre', 'day']) { try { await clickA(owner, 'openTg', k, { wait: 1200 }); } catch (e) { } }
  await shot(owner, 'stg-after'); await dump(owner, 'stg-after');
});


async function diagC(tag) {
  try {
    const d = await owner.page.evaluate(async C => { const fs = firebase.firestore(); const q = await fs.collection('people').where('cohorts', 'array-contains', C).get(); const out = []; for (const x of q.docs) { const s = await fs.doc(`people/${x.id}/c/${C}`).get(); out.push(s.exists ? Object.keys(s.data()).sort().join(',') : '∅'); } return out; }, C);
    LOG.steps.push({ name: 'حقول people/c: ' + tag, ok: true, ms: 0, note: JSON.stringify(d) });
  } catch (e) { LOG.steps.push({ name: 'حقول people/c: ' + tag, ok: false, ms: 0, err: String(e).slice(0, 200) }); }
}
const P = [];
for (let i = 1; i <= 5; i++) P.push(await actor('p' + i, { mobile: true }));

for (const [i, p] of P.entries()) {
  await step(`تسجيل المشارك ${i + 1}`, async () => {
    await p.page.goto(BASE + '#c-' + C); await settle(p.page, 3500);
    if (i === 0) { await shot(p, 'landing'); await dump(p, 'landing'); }
    for (let k = 0; k < 6; k++) {
      const n = await autofill(p, i + 1);
      const acts = await actsOf(p);
      if (i === 0) { await shot(p, 'reg-' + k); await dump(p, 'reg-' + k); }
      const nx = acts.find(x => x.a === 'regN') || acts.find(x => x.a === 'pf');
      const sub = await p.page.locator('#app form button[type=submit], #app form button:not([type])').filter({ visible: true }).count();
      if (nx) await clickA(p, nx.a, nx.k || null, { wait: 1800 });
      else if (sub) { await p.page.locator('#app form button[type=submit], #app form button:not([type])').filter({ visible: true }).last().click(); await settle(p.page, 2200); }
      else break;
    }
    await shot(p, 'after-reg'); await dump(p, 'after-reg');
  });
}


const HARD = {};
async function runAssess(p, tag, verbose) {
  const seen = {}; const sp = tag === 'pre' && p.name === 'p2'; const H = HARD[p.name + tag] = { neu: 0, to: 0, back: 0, simple: 0, refl: 0 };
  for (let q = 0; q < 160; q++) {
    const ac = await actsOf(p); const A = new Set(ac.map(x => x.a));
    const key = [...A].filter(x => !['nav', 'back', 'fz', 'bell', 'sndTg', 'asQuit'].includes(x)).join(',');
    seen[key] = (seen[key] || 0) + 1;
    if (verbose && seen[key] === 1) { await shot(p, `${tag}-${q}`); await dump(p, `${tag}-${q}`); }
    if (seen[key] > 40) throw new Error('حلقة متكررة في التقييم عند: ' + key);
    if (A.has('asStart')) { await clickA(p, 'asStart', null, { wait: 1000 }); continue; }
    if (A.has('asStory')) { const tx = await p.page.evaluate(() => document.body.innerText); LOG.steps.push({ name: `قصة التقييم (${tag}) لـ ${p.name}`, ok: /لا علاقة لها بنشاط المحاكاة/.test(tx) && /مشروع «(وصل|امتداد)»/.test(tx) && /العملاء|العميل الرئيس/.test(tx) && !/المستفيدين|الجهة المانحة/.test(tx), ms: 0, note: (tx.match(/مشروع «(وصل|امتداد)»/) || [''])[0] }); await shot(p, `${tag}-story`); await clickA(p, 'asStory', null, { wait: 900 }); const t2 = await p.page.evaluate(() => document.body.innerText); LOG.steps.push({ name: `المشهد الأول (${tag}) لـ ${p.name}`, ok: /ماذا تفعل أولاً؟/.test(t2) && /الشهر 1 من 6/.test(t2), ms: 0, note: t2.slice(0, 0) }); await shot(p, `${tag}-scene1`); continue; }
    if (A.has('ans')) {
      const tx = await p.page.evaluate(() => (document.querySelector('#app') || document.body).innerText);
      if (/عودة إلى موقف سابق/.test(tx)) H.back++; if (/صيغة مبسطة/.test(tx)) H.simple++; if (/بعيداً عن المشروع/.test(tx)) H.refl++;
      if (sp && /الاجتماع الأول/.test(tx) && !/صيغة مبسطة/.test(tx) && H.neu < 2) { H.neu++; if (H.neu === 2) await shot(p, 'pre-retry'); await clickA(p, 'ansN', null, { wait: 600 }); continue; }
      if (sp && /ملاحظات الميدان/.test(tx) && !H.to) { H.to = 1; await sleep(47000); await settle(p.page, 800); continue; }
      if (sp && /صيغة مبسطة/.test(tx) && !H.shotS) { H.shotS = 1; await shot(p, 'pre-simple'); }
      await p.page.locator('[data-a="ans"]').filter({ visible: true }).nth(q % 2).click(); await sleep(380); continue; }
    if (A.has('ctxLv')) { const b = p.page.locator('[data-a="ctxLv"]').filter({ visible: true }); const n = await b.count(); for (let i = 0; i < n; i++) { try { await b.nth(i).click({ timeout: 1500 }); } catch (e) { } } }
    for (const f of ['ctxF', 'folF', 'planF']) {
      if (await p.page.locator('#' + f).filter({ visible: true }).count()) { await autofill(p, 3); await p.page.locator(`#${f} button[type=submit], #${f} button:not([type])`).filter({ visible: true }).last().click(); await settle(p.page, 1500); }
    }
    if (A.has('momO')) { const ids = await p.page.locator('[data-a="momO"]').evaluateAll(es => [...new Set(es.map(e => e.dataset.i))]); for (const id of ids) { try { await p.page.locator(`[data-a="momO"][data-i="${id}"]`).first().click({ timeout: 1500 }); await sleep(150); } catch (e) { } } if (A.has('momNext')) { await clickA(p, 'momNext', null, { wait: 1200 }); continue; } }
    if (A.has('fq')) { const b = p.page.locator('[data-a="fq"]').filter({ visible: true }); const n = await b.count(); for (let i = 0; i < n; i += 4) { try { await b.nth(i + ((i / 4) % 4)).click({ timeout: 1500 }); await sleep(120); } catch (e) { } } }
    const nx = ['behDone', 'momNext', 'focusSet', 'focusNext', 'fpl'].find(x => A.has(x));
    if (nx) { await autofill(p, 3); await clickA(p, nx, null, { wait: 1200 }); continue; }
    if (!A.has('ctxLv')) break;
  }
  await settle(p.page, 2000);
}
const startAssess = async (p, kind) => { await p.page.goto(BASE + '#c-' + C); await settle(p.page, 2500); const ac = await actsOf(p); const st = ac.find(x => x.a === 'startAs' && (!kind || x.k === kind)); if (!st) return false;
  const html = await p.page.locator(`[data-a="startAs"][data-k="${st.k}"]`).first().evaluate(e => e.outerHTML);
  await p.page.locator(`[data-a="startAs"][data-k="${st.k}"]`).first().evaluate(e => e.click()); await settle(p.page, 1500);
  const h = await p.page.evaluate(() => (document.querySelector('#app h1, #app .hd h1, #app h2') || {}).innerText || '');
  LOG.steps.push({ name: `بدء التقييم ${st.k} لـ ${p.name}`, ok: true, ms: 0, note: html.slice(0, 200) + ' => ' + h.slice(0, 80) }); return true; };

for (const [i, p] of P.entries()) {
  await step(`التقييم الذاتي القبلي للمشارك ${i + 1}`, async () => {
    if (!(await startAssess(p, 'pre'))) { await dump(p, 'no-startAs'); throw new Error('زر بدء التقييم غير ظاهر'); }
    await runAssess(p, 'pre', i === 0);
    if (p.name === 'p2') { const H = HARD['p2pre']; LOG.steps.push({ name: 'مسارات الصعوبة: يصعب عليّ مرتين وانتهاء الوقت', ok: H.neu === 2 && H.back >= 1 && H.simple >= 2 && H.refl >= 4, ms: 0, note: JSON.stringify(H) }); }
    await shot(p, 'pre-done'); await dump(p, 'pre-done');
  });

if (i === 0) await step('عارض دليل المشارك داخل المنصة', async () => {
  const p = P[0]; if (!(await actsOf(p)).some(x => x.a === 'gdOpen')) { await p.page.goto(BASE + '#c-' + C); await settle(p.page, 2000); }
  await clickA(p, 'gdOpen', null, { wait: 2500 });
  const n = await p.page.locator('#gdv img').count(); if (n !== 49) throw new Error('عدد صفحات الدليل ' + n);
  await p.page.waitForFunction(() => { const im = document.querySelector('#gdv img'); return im && im.complete && im.naturalWidth > 0 }, null, { timeout: 15000 });
  await shot(p, 'guide-view'); await p.page.click('#gdvX'); await sleep(400);
  if (await p.page.locator('#gdv').count()) throw new Error('لم يُغلق العارض');
});await diagC('بعد القبلي');
}
await step('تثبيت القطاع والصيغة بعد التقييم القبلي', async () => {
  await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 3000); await clickA(owner, 'adt', 'set', { wait: 1500 });
  let n = 0, dis = 0; for (const k of ['gen', 'team', 'pre', 'day', 'fu']) { await clickA(owner, 'setT', k, { wait: 1000 }); n = await owner.page.locator('[data-a="setSec"]').count(); if (n) { dis = await owner.page.locator('[data-a="setSec"]:disabled, [data-a="setAsv"]:disabled').count(); break; } }
  await shot(owner, 'sector-locked'); if (!n || dis !== 5) throw new Error('الأزرار ' + n + ' المعطّلة ' + dis);
});
await step('لوحة المدير بعد التسجيل', async () => {
  await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 3000);
  for (const k of ['ov', 'set', 'ppl', 'jrn']) { await clickA(owner, 'adt', k, { wait: 1800 }); await shot(owner, 'after-' + k); await dump(owner, 'after-' + k); }
});

await step('المراسلات من الشريط العلوي', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500);
  const b = owner.page.locator('[data-a="msgO"]').first(); if (!(await b.count())) throw new Error('لا زر المراسلات في الشريط العلوي');
  await b.evaluate(el => el.click()); await settle(owner.page, 1200);
  const t = await owner.page.locator('.mdrw').innerText().catch(() => ''); if (!/إرسال إشعار/.test(t)) throw new Error('اللوحة لا تعرض المراسلات');
  await shot(owner, 'msg-drawer'); await owner.page.keyboard.press('Escape'); await settle(owner.page, 800);
  if (await owner.page.locator('.mdrw').count()) throw new Error('اللوحة لم تُغلق');
});
await step('نظرة عامة: إشعار لمشارك واحد بقالب', async () => {
  await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 2500); await clickA(owner, 'adt', 'ppl', { wait: 1500 });
  const b = owner.page.locator('[data-a="pmOpen"][data-k="n"]').first(); if (!(await b.count())) throw new Error('زر الإشعار غير ظاهر');
  await b.evaluate(el => el.click()); await settle(owner.page, 800);
  await owner.page.locator('[data-a="pmT"][data-k="pre"]').first().evaluate(el => el.click()); await settle(owner.page, 600);
  const v = await owner.page.locator('#pmX').inputValue(); if (!/القبلي/.test(v)) throw new Error('القالب لم يُملأ');
  await shot(owner, 'pm-box');
  await owner.page.locator('[data-a="pmSend"]').first().evaluate(el => el.click()); await settle(owner.page, 2500);
  if (await owner.page.locator('#pmX').count()) throw new Error('لم يُرسل الإشعار');
  let n = 0; for (const q of P) n += await q.page.evaluate(async () => { const fs = firebase.firestore(); const u = firebase.auth().currentUser.uid; return (await fs.collection('people/' + u + '/ntf').get()).size });
  LOG.steps.push({ name: 'إشعارات وصلت للمشاركين: ' + n, ok: n >= 1, ms: 0 });
});

await step('شاشة الميسّر قبل الجولات', async () => { await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 3000); await shot(owner, 'fac-before'); await dump(owner, 'fac-before'); });

await step('شاشة المشارك 1 بعد فتح يوم الورشة', async () => { const p = P[0]; await p.page.goto(BASE + '#c-' + C); await settle(p.page, 3000); await shot(p, 'home-day'); await dump(p, 'home-day'); });


const has = async (a, act) => (await actsOf(a)).some(x => x.a === act);
const tryA = async (a, act, k) => { if (!(await actsOf(a)).some(x => x.a === act && (k == null || x.k === k))) return false; await clickA(a, act, k ?? null); return true; };

for (const [i, p] of P.entries()) {
  await step(`المشارك ${i + 1}: المجموعة والدور`, async () => {
    await p.page.goto(BASE + '#c-' + C); await settle(p.page, 2500);
    if (i === 0) { await shot(p, 'pick-home'); await dump(p, 'pick-home'); }
    if (await has(p, 'pickT')) { await p.page.locator('[data-a="pickT"]').filter({ visible: true }).first().click(); await settle(p.page, 2000); }
    if (i === 0) { await shot(p, 'pick-after'); await dump(p, 'pick-after'); }
    if (!/#t-/.test(p.page.url())) { await p.page.goto(BASE + '#t-' + C + '-1'); await settle(p.page, 2500); }
    if (i === 0) { await shot(p, 'table'); await dump(p, 'table'); }
    const cl = p.page.locator('[data-a="claim"]:not([disabled])').filter({ visible: true }).first();
    if (await cl.count()) { await cl.click(); await settle(p.page, 2200); }
    await shot(p, 'role'); await dump(p, 'role');
  });
await diagC('بعد اختيار الدور');
}

await step('الميسّر: الجولة التجريبية ثم الجولة الأولى', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500); await shot(owner, 'fac-ready'); await dump(owner, 'fac-ready');
  if (!(await tryA(owner, 'pracT')) ) await tryA(owner, 'pracAll');
  await settle(owner.page, 2000); await shot(owner, 'fac-prac'); await dump(owner, 'fac-prac');
  await settle(P[0].page, 1500); await shot(P[0], 'prac'); await dump(P[0], 'prac');
  if (!(await tryA(owner, 'pracEnd'))) await tryA(owner, 'pracEndAll');
  await settle(owner.page, 1500); await shot(owner, 'fac-prac-end'); await dump(owner, 'fac-prac-end');
  // إعادة الجولة التجريبية ثم إنهاؤها مرة ثانية
  const again = await tryA(owner, 'pracT') || await tryA(owner, 'pracAll');
  if (!again) throw new Error('لا يظهر زر إعادة الجولة التجريبية');
  await settle(owner.page, 1500);
  if (!(await tryA(owner, 'pracEnd'))) await tryA(owner, 'pracEndAll');
  await settle(owner.page, 1500); await shot(owner, 'fac-prac-end2');
});
await step('إضافة مشارك برابط دعوة', async () => {
  await clickA(owner, 'ftab', 'ppl', { wait: 1200 });
  await owner.page.locator('[data-a="pRep"][data-u="new"]').first().evaluate(el => el.click()); await settle(owner.page, 800);
  await owner.page.fill('#paN', 'مدعو برابط'); await owner.page.locator('#paN').dispatchEvent('input');
  await owner.page.locator('[data-a="pLink"]').first().evaluate(el => el.click()); await settle(owner.page, 2500);
  const t = await owner.page.locator('code').first().textContent(); if (!/#c-/.test(t || '')) throw new Error('لا رابط: ' + t);
  await shot(owner, 'add-link');
  await owner.page.locator('[data-a="pRepX"]').first().evaluate(el => el.click()); await settle(owner.page, 1500);
  if (!(await owner.page.getByText('مدعو برابط').count())) throw new Error('لم يظهر في المدعوين');
});
await step('غرفة القيادة: مرحلة قبل الورشة وبعدها', async () => {
  await clickA(owner, 'ftab', 'ppl', { wait: 1200 });
  if (!(await owner.page.locator('[data-a="pmOpen"]').count())) throw new Error('لا جدول مشاركين في «قبل الورشة»');
  await shot(owner, 'cr-pre');
  await clickA(owner, 'ftab', 'rep', { wait: 1200 }); await shot(owner, 'cr-post');
  await clickA(owner, 'ftab', 'jrn', { wait: 1200 });
});
await step('غرفة القيادة: إطارا الإعدادات والجولات وإدارة المشاركين', async () => {
  const n = await owner.page.locator('.ctlF').count(); if (n < 3) throw new Error('الإطارات ' + n);
  if (!(await owner.page.locator('#moveF').count())) throw new Error('نقل المشارك ليس داخل غرفة القيادة');
});
await diagC('بعد التجربة');

for (let r = 1; r <= 7; r++) {
  if (r === 4) await step('وقفة تأمل: شاشة الوقفة بمراحلها الأربع', async () => {
    await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2000);
    await tryA(owner, 'startT'); await settle(owner.page, 1500);
    const tget = () => owner.page.evaluate(C => firebase.firestore().doc(`cohorts/${C}/tables/1`).get().then(x => x.data()), C);
    let g = await tget();
    LOG.steps.push({ name: 'الجولة 4 لا تبدأ قبل الوقفة', ok: !(g.rt && g.rt.r === 4), ms: 0 });
    await tryA(owner, 'skipT'); await settle(owner.page, 2000);
    let n = 0;
    for (const [i, p] of P.entries()) {
      await p.page.goto(BASE + '#t-' + C + '-1'); await settle(p.page, 3500);
      if (!(await p.page.locator('[data-a="plsSet"]').count())) { await settle(p.page, 3000); if (!(await p.page.locator('[data-a="plsSet"]').count())) { await dump(p, 'no-pulse'); continue; } }
      const tx = await p.page.locator('.popw').innerText();
      if (!n) { await shot(p, 'pause-1'); LOG.steps.push({ name: 'المرحلة ① تبيّن المسؤول (جميع الأعضاء)', ok: /جميع الأعضاء/.test(tx) && /① النبض/.test(tx), ms: 0 }); }
      for (const [k, v] of [['a', String(2 + i % 3)], ['b', String(3 + i % 2)], ['c', '3'], ['d', String(2 + i % 2)], ['ch', i % 2 ? 'frank' : 'voice']]) { await p.page.locator(`[data-a="plsSet"][data-k="${k}"][data-v="${v}"]`).first().evaluate(el => el.click()); await sleep(250); }
      await clickA(p, 'plsSend', null, { wait: 1500 }); n++;
    }
    LOG.steps.push({ name: 'أرسل نبض الفريق: ' + n, ok: n >= 4, ms: 0 });
    let ld = null; for (const p of P) { await settle(p.page, 2500); if (await p.page.locator('[data-a="plsLead"]').count()) { ld = p; break } }
    if (!ld) { for (const p of P) await dump(p, 'no-lead-pulse'); throw new Error('لم تظهر المرحلة ② للقائد'); }
    const mem = P.find(p => p !== ld);
    await shot(ld, 'pause-2-lead'); const lt = await ld.page.locator('.popw').innerText();
    if (!/ما يقوله فريقنا/.test(lt) || /الأمان النفسي|المعرفة التشاركية|الأسرار/.test(lt)) throw new Error('المرحلة ② ناقصة أو تذكر الجدارات');
    await ld.page.locator('[data-a="plsLead"][data-v="voice"]').first().evaluate(el => el.click()); await sleep(2500);
    const mt = await mem.page.locator('.popw').innerText(); await shot(mem, 'pause-2-member');
    LOG.steps.push({ name: 'العضو يرى النتيجة المجمّعة وأن القائد يختار', ok: /ما يقوله فريقنا/.test(mt) && /القائد/.test(mt), ms: 0 });
    await clickA(ld, 'plsLeadGo', null, { wait: 2500 });
    g = await tget(); if (!g.mid || g.mid.k !== 'voice' || !g.mid.n) throw new Error('لم يُحفظ اختيار القائد: ' + JSON.stringify(g.mid));
    await settle(mem.page, 2500); let t3 = await mem.page.locator('.popw').innerText(); await shot(mem, 'pause-3');
    LOG.steps.push({ name: 'المرحلة ③ سؤال النقاش والتركيز للجميع', ok: /ما الذي يساعدنا في النصف الثاني/.test(t3) && /أن نسمع من الجميع/.test(t3) && /القائد يدير/.test(t3), ms: 0 });
    await ld.page.evaluate(C => firebase.firestore().doc(`cohorts/${C}/tables/1`).update({ 'mp.n1': Date.now() }), C); await sleep(2500);
    let cm = 0; for (const p of P) { await settle(p.page, 1200); const b = p.page.locator('[data-a="mpCommit"]'); if (await b.count()) { await b.first().evaluate(el => el.click()); cm++; await sleep(600); } }
    g = await tget(); LOG.steps.push({ name: 'الالتزامات في المرحلة ③: ' + Object.keys((g.mp || {}).cm || {}).length, ok: Object.keys((g.mp || {}).cm || {}).length >= 4, ms: 0 });
    await ld.page.evaluate(C => firebase.firestore().doc(`cohorts/${C}/tables/1`).update({ 'mp.n2': Date.now() }), C); await sleep(2500);
    const t4 = await mem.page.locator('.popw').innerText().catch(() => ''); await shot(mem, 'pause-4');
    LOG.steps.push({ name: 'المرحلة ④ العودة للقاعة (الميسّر)', ok: /انتهت وقفتكم/.test(t4) && /الميسّر/.test(t4), ms: 0 });
  });
  await step(`الجولة ${r}`, async () => {
    await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2000);
    if (!(await tryA(owner, 'startT'))) await tryA(owner, 'startAll');
    await settle(owner.page, 2000); if (r <= 2) { await shot(owner, `fac-r${r}`); await dump(owner, `fac-r${r}`); }
    for (const p of P) { await p.page.goto(BASE + '#t-' + C + '-1'); }
    await settle(P[4].page, 3000);
    if (r === 1) { const te = await P[2].page.locator('#rto').innerText().catch(() => ''); LOG.steps.push({ name: 'لوحة الأحداث عند بدء الجولة 1', ok: /بدأت الجولة 1/.test(te), ms: 0, err: te.slice(0, 100) }); await shot(P[2], 'ev-board'); }
    if (r === 2) { await owner.page.goto(BASE + '#h-' + C); await settle(owner.page, 2500); const ht = await owner.page.locator('.hall').innerText().catch(() => ''); LOG.steps.push({ name: 'الشاشة الرئيسية للقاعة', ok: /مجموعة 1/.test(ht) && !/حصص/.test(ht), ms: 0, err: ht.slice(0, 100) }); await shot(owner, 'hall'); }
    if (r === 3) { await settle(owner.page, 1500); await shot(owner, 'fac-skip'); const sk = await tryA(owner, 'skipT'); await settle(P[2].page, 3000); const te = await P[2].page.locator('#rto').innerText().catch(() => ''); LOG.steps.push({ name: 'الميسّر يتجاوز لوحة الأحداث', ok: !!sk && !/بدأت الجولة 3/.test(te), ms: 0, err: te.slice(0, 80) }); }
    else { await sleep(16000); let eg = false; for (const p of P) { await settle(p.page, 300); if (await has(p, 'evGo')) { await clickA(p, 'evGo', null, { wait: 1500 }); eg = true; break } }
    if (r === 1) LOG.steps.push({ name: 'القائد يغلق لوحة الأحداث للجميع', ok: eg, ms: 0 }); }
    for (const p of P) await settle(p.page, 300);
    if (r === 1) { await shot(P[0], 'r1-start'); await dump(P[0], 'r1-start'); }
    if (r === 1) { await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2000); await clickA(owner, 'closeT', null, { wait: 800 }); if (!(await has(owner, 'closeT2'))) throw new Error('لا تأكيد لإغلاق الجولة'); await shot(owner, 'close-confirm'); await clickA(owner, 'closeX', null, { wait: 600 }); }
    // اقتراح وتصويت
    // تصويت يطلبه القائد، ونافذة إلزامية عند الأعضاء
    let ld = null; for (const p of P) { if (await p.page.locator('[data-a="lvAsk"]').count()) { ld = p; break } }
    if (r === 1 && !ld) throw new Error('لا يظهر «طلب تصويت» للقائد');
    if (r === 1 && (await P.find(p => p !== ld).page.locator('#propSel').count())) throw new Error('لوحة الاقتراحات القديمة ما زالت ظاهرة');
    if (ld && r <= 2) { await ld.page.locator('[data-a="lvPick"]').first().evaluate(el => el.click()); await sleep(500); await clickA(ld, 'lvAsk', null, { wait: 2000 }); }
    let vn = 0; for (const p of P) { if (p === ld) continue; await settle(p.page, 1200); const vb = p.page.locator('.popw [data-a="vote"][data-v="1"]').first(); if (await vb.count()) { if (r === 1 && !vn) await shot(p, 'vote-modal'); await vb.evaluate(el => el.click()); vn++; await sleep(700); } }
    if (r === 1) { LOG.steps.push({ name: 'نوافذ التصويت المعروضة: ' + vn, ok: vn >= 1, ms: 0 }); if (ld) { await settle(ld.page, 1500); await shot(ld, 'vote-leader'); } }
    // القرار والماء
    for (const p of P) {
      const dm = p.page.locator('[data-a="dm"]').filter({ visible: true }).first(); if (await dm.count()) { await dm.evaluate(el => el.click()); await sleep(500); }
      const dw = p.page.locator('[data-a="dw"]').filter({ visible: true }).first(); if (P.indexOf(p) < 2 && r % 2 === 1 && await dw.count() && !/✓/.test(await dw.innerText())) { await dw.evaluate(el => el.click()); await sleep(400); }
      const sd = p.page.locator('[data-a="send"]').filter({ visible: true }).first(); if (await sd.count()) { await sd.evaluate(el => el.click()); await sleep(900); }
    }
    if (r === 1) { for (const [i, p] of P.entries()) { await shot(p, `r1-sent`); await dump(p, `r1-sent`); } }
    // القائد يوزع وينهي
    let done = false;
    for (const p of P) {
      await settle(p.page, 600);
      if (await has(p, 'resolve')) { if (r === 1) { await shot(p, 'r1-leader'); await dump(p, 'r1-leader'); } await clickA(p, 'resolve', null, { wait: 2500 }); if (await has(p, 'resolveX')) await clickA(p, 'resolveX', null, { wait: 2500 }); done = true; await shot(p, `r${r}-after`); await dump(p, `r${r}-after`); break; }
    }
    if (!done) throw new Error('لم يظهر زر إنهاء الجولة للقائد');
    if (r === 1) { const q = P[1]; await settle(q.page, 3500); const t1 = await q.page.locator('#rto').innerText().catch(() => '');
      LOG.steps.push({ name: 'نتائج الجولة 1 والنقاش', ok: /انتهت الجولة 1/.test(t1) && /للنقاش الآن/.test(t1), ms: 0, err: t1.slice(0, 120) }); await shot(q, 'round-results'); }
  });
if (r === 1 || r === 7) await diagC('بعد الجولة ' + r);
}


await step('ختام المجموعة: أربع شاشات', async () => {
  for (const p of P) { await p.page.goto(BASE + '#t-' + C + '-1'); } await settle(P[0].page, 3000);
  const t0 = await P[1].page.locator('#rto').innerText().catch(() => ''); if (!/ختام الرحلة/.test(t0)) throw new Error('لا شاشة ختام: ' + t0.slice(0, 80));
  await shot(P[1], 'close-1');
  for (let i = 0; i < 4; i++) { let ok = false; for (let w = 0; w < 80 && !ok; w++) { for (const p of P) { const b = p.page.locator('[data-a="clsNext"]').first(); if (await b.count()) { await b.evaluate(el => el.click()); ok = true; break } } if (!ok) await sleep(1000) } if (!ok) throw new Error('لم يظهر «التالي» للقائد في الشاشة ' + (i + 1)); await sleep(2000); if (i === 1) await shot(P[1], 'close-3') }
});
await step('تقييم أعضاء المجموعة', async () => {
  for (const [i, p] of P.entries()) {
    await p.page.goto(BASE + '#t-' + C + '-1'); await settle(p.page, 2500);
    if (await p.page.locator('[data-a="plsSend"][data-k="end"]').count()) { if (i === 0) await shot(p, 'pulse-end'); for (const k of ['a', 'b', 'c', 'd']) { await p.page.locator(`[data-a="plsSet"][data-k="${k}"][data-v="4"]`).first().evaluate(el => el.click()); await sleep(200); } await clickA(p, 'plsSend', 'end', { wait: 1500 }); if (i === 0) LOG.steps.push({ name: 'نبض الختام قبل تقييم الأعضاء', ok: true, ms: 0 }); }
    if (i === 0) { await shot(p, 'peer-0'); await dump(p, 'peer-0'); }
    for (let k = 0; k < 30; k++) {
      const A = new Set((await actsOf(p)).map(x => x.a));
      if (A.has('pqSet')) { const b = p.page.locator('[data-a="pqSet"]').filter({ visible: true }); const n = await b.count(); for (let j = 0; j < n; j += 5) { try { await b.nth(j + 1 + (j / 5) % 3).evaluate(el => el.click()); await sleep(120); } catch (e) { } } }
await diagC('بعد تقييم الأعضاء');
      if (A.has('pqSelf')) { const b = p.page.locator('[data-a="pqSelf"]').filter({ visible: true }); const n = await b.count(); for (let j = 0; j < n; j += 4) { try { await b.nth(j + 2).evaluate(el => el.click()); await sleep(120); } catch (e) { } } }
      await autofill(p, i + 1);
      if (A.has('pqNext')) { await clickA(p, 'pqNext', null, { wait: 900 }); continue; }
      if (A.has('pqSend')) { await clickA(p, 'pqSend', null, { wait: 1500 }); break; }
      break;
    }
    await shot(p, 'peer-done'); await dump(p, 'peer-done');
  }
});

for (const [i, p] of P.entries()) {
  await step(`التقييم الذاتي البعدي للمشارك ${i + 1}`, async () => {
    if (!(await startAssess(p, 'post'))) { await shot(p, 'no-post'); await dump(p, 'no-post'); throw new Error('زر بدء التقييم البعدي غير ظاهر'); }
    await runAssess(p, 'post', i === 0); await shot(p, 'post-done'); await dump(p, 'post-done');
  });
await diagC('بعد البعدي');
}

await step('الميسّر: أبرز المواقف بعد البعدي', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500); await shot(owner, 'fac-after7'); await dump(owner, 'fac-after7');
  if (!(await tryA(owner, 'revT'))) await tryA(owner, 'revAll');
  await settle(owner.page, 2000); await shot(owner, 'fac-rev'); await dump(owner, 'fac-rev');
  await P[0].page.goto(BASE + '#t-' + C + '-1'); await settle(P[0].page, 2500); await shot(P[0], 'highlights'); await dump(P[0], 'highlights'); { const ht = await P[0].page.locator('body').innerText(); LOG.steps.push({ name: 'نبض الفريق في أبرز المواقف', ok: /نبض الفريق/.test(ht), ms: 0 }); }
});
await step('لوحة الختام: ملء الشاشة وكل المحاور', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500);
  await clickA(owner, 'board', null, { wait: 1500 }); await clickA(owner, 'bFull', null, { wait: 1200 });
  if (!(await owner.page.locator('.brd.bfull').count())) throw new Error('لا ملء شاشة');
  await clickA(owner, 'bAll', null, { wait: 1500 }); const n = await owner.page.locator('.brd .bbody').count(); if (n < 7) throw new Error('المحاور ' + n);
  if (!(await owner.page.locator('.bfield').count())) throw new Error('لا سؤال ميدان');
  await shot(owner, 'board-full'); await owner.page.keyboard.press('Escape'); await settle(owner.page, 800);
  await owner.page.evaluate(() => window.scrollTo(0, 0)); await shot(owner, 'ctrl-room'); await dump(owner, 'ctrl-room');
});

await step('مشغّل الورشة', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500);
  if (!(await owner.page.locator('[data-a="runGo"]').count())) { await dump(owner, 'no-runner'); throw new Error('لا يظهر مشغّل الورشة'); }
  await owner.page.locator('#runFrom').selectOption(String(14)); await clickA(owner, 'runGo', null, { wait: 3000 });
  const t = await owner.page.locator('body').innerText(); await shot(owner, 'runner');
  if (!/الختام والخطوات القادمة/.test(t) || !/أمهلني|إيقاف المشغّل/.test(t)) throw new Error('لوحة المشغّل ناقصة');
  await owner.page.goto(BASE + '#h-' + C); await settle(owner.page, 2500); const h = await owner.page.locator('body').innerText(); await shot(owner, 'runner-hall');
  LOG.steps.push({ name: 'الشاشة الرئيسية تعرض الفقرة الحالية', ok: /الختام والخطوات القادمة/.test(h), ms: 0 });
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2000); await clickA(owner, 'runOff', null, { wait: 2000 });
});

await step('مراجعة النتائج واعتمادها', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500);
  await clickA(owner, 'openTg', 'res', { wait: 4000 }); await shot(owner, 'fac-res'); await dump(owner, 'fac-res');
  for (const [i, p] of P.entries()) {
    await p.page.goto(BASE + '#c-' + C); await settle(p.page, 3000);
    const b = p.page.locator('[data-a="showRes"][data-k="post"]').first(); if (!(await b.count())) { await dump(p, 'no-res'); throw new Error('لا زر مراجعة النتائج للمشارك ' + (i + 1)); }
    await b.evaluate(el => el.click()); await settle(p.page, 1500);
    const tx = await p.page.locator('body').innerText();
    if (!/ما رآه أعضاء مجموعتك/.test(tx) || !/قبل الورشة/.test(tx) || !/من نتائجي إلى ميداني/.test(tx)) throw new Error('شاشة النتائج ناقصة');
    if (i === 0) { await shot(p, 'res-view'); await dump(p, 'res-view'); await p.page.locator('#resN').fill('النتائج قريبة مما أراه في عملي'); }
    await p.page.locator('#rfC').fill('إطلاق برنامج جديد بموارد أقل في جهتي'); await p.page.locator('#rfS').fill('تأخر التمويل'); await p.page.locator('#rfL').fill('أسأل كل عضو عما يعرفه قبل القرار');
    await p.page.locator('#resF button').first().evaluate(el => el.click()); await settle(p.page, 2000);
    const ok = await p.page.evaluate(async C => { const u = firebase.auth().currentUser.uid; const x = await firebase.firestore().doc(`people/${u}/c/${C}`).get(); const d = x.exists ? x.data() : {}; return !!(d.resOk && d.fld && d.fld.lesson && d.post && d.post.ctx && /موارد أقل/.test(d.post.ctx.ch || '') && d.post.sc); }, C);
    if (!ok) throw new Error('لم يُحفظ اعتماد النتائج للمشارك ' + (i + 1));
    if (i === 0) await shot(p, 'res-ok');
  }
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500); await tryA(owner, 'postCnt'); await settle(owner.page, 3000);
  const t = await owner.page.locator('body').innerText(); const mm = t.match(/اعتمد نتائجه (\d+) من (\d+)/); if (!mm || mm[1] !== mm[2]) { await dump(owner, 'res-cnt'); throw new Error('عدّاد الاعتماد لم يكتمل'); }
  await shot(owner, 'fac-res-done');
});

await step('الميسّر: عدّاد البعدي وإغلاق الورشة', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500);
  const diag = await owner.page.evaluate(async C => { const fs = firebase.firestore(); const q = await fs.collection('people').where('cohorts', 'array-contains', C).get(); const out = []; for (const d of q.docs) { const x = await fs.doc(`people/${d.id}/c/${C}`).get(); const c = x.exists ? x.data() : {}; out.push({ id: d.id.slice(0, 6), role: c.role, table: c.table, aT: c.aT, pre: !!c.pre, post: !!c.post, peer: !!c.peer }); } return out; }, C);
  LOG.steps.push({ name: 'تشخيص عدّاد البعدي', ok: true, ms: 0, note: JSON.stringify(diag) });
  await tryA(owner, 'postCnt'); await settle(owner.page, 2500); await shot(owner, 'fac-postcount'); await dump(owner, 'fac-postcount');
});

await step('التقارير: مسودة واعتماد', async () => {
  await owner.page.goto(BASE + '#o-' + C); await settle(owner.page, 2500);
  { const os0 = owner.page.locator('[data-a="obsSel"]').filter({ visible: true }).first(); if (await os0.count()) { await os0.evaluate(el => el.click()); await settle(owner.page, 1200); } const rm = owner.page.locator('[data-a="obsMode"][data-v="rate"]').filter({ visible: true }).first(); if (await rm.count()) { await rm.evaluate(el => el.click()); await settle(owner.page, 1500); } }
  await shot(owner, 'obs-rate'); await dump(owner, 'obs-rate');
  if (!(await owner.page.locator('[data-a="openRep"]').filter({ visible: true }).count())) { const os = owner.page.locator('[data-a="obsSel"]').filter({ visible: true }).first(); if (await os.count()) { await os.evaluate(el => el.click()); await settle(owner.page, 1500); await shot(owner, 'obs-sel'); await dump(owner, 'obs-sel'); } }
  if (!(await owner.page.locator('[data-a="openRep"]').filter({ visible: true }).count())) { await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500); await shot(owner, 'fac-reps'); await dump(owner, 'fac-reps'); }
  { const lv = owner.page.locator('[data-a="lvl"][data-v="3"]').filter({ visible: true }); const n = await lv.count(); for (let i = 0; i < n; i++) { try { await lv.nth(i).evaluate(el => el.click()); await sleep(500); } catch (e) { } } await settle(owner.page, 1500); LOG.steps.push({ name: 'تحديد المستويات: ' + n, ok: n >= 4, ms: 0 }); }
  const or = owner.page.locator('[data-a="openRep"]').filter({ visible: true }).first();
  if (!(await or.count())) throw new Error('زر فتح التقرير غير ظاهر');
  await or.evaluate(el => el.click()); await settle(owner.page, 2500); await shot(owner, 'rep-open'); await dump(owner, 'rep-open');
  if ((await tryA(owner, 'manual')) || (await tryA(owner, 'draft'))) { await settle(owner.page, 3000); await shot(owner, 'rep-draft'); await dump(owner, 'rep-draft'); }
  await autofill(owner, 1);
  const ap = owner.page.locator('[data-a="saveRep"][data-s="approved"]').filter({ visible: true }).first();
  if (!(await ap.count())) throw new Error('زر اعتماد التقرير غير ظاهر');
  await ap.evaluate(el => el.click()); await settle(owner.page, 2500); await shot(owner, 'rep-saved'); await dump(owner, 'rep-saved');
});

await step('فتح مرحلة التقرير', async () => { await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 2500); await clickA(owner, 'adt', 'jrn', { wait: 1500 }); await tryA(owner, 'openTg', 'report'); await shot(owner, 'stg-report'); await dump(owner, 'stg-report'); });

await step('المشارك 1: التقرير واعتماد الخطة', async () => {
  const p = P[0]; await p.page.goto(BASE + '#c-' + C); await settle(p.page, 3000); await shot(p, 'rep-home'); await dump(p, 'rep-home');
  if (!(await p.page.locator('#adoptF').count()) && (await has(p, 'showRep'))) { await clickA(p, 'showRep', null, { wait: 2500 }); await shot(p, 'rep-view'); await dump(p, 'rep-view'); }
  if (await p.page.locator('#adoptF').count()) { await autofill(p, 1); await p.page.locator('#adoptF button[type=submit], #adoptF button:not([type])').filter({ visible: true }).last().click(); await settle(p.page, 2500); await shot(p, 'adopted'); await dump(p, 'adopted'); }
  else throw new Error('نموذج اعتماد الخطة غير ظاهر للمشارك (قد يحتاج فتح مرحلة التقرير)');
});

await step('المشارك 1: تابع خطتك مع Claude', async () => {
  const p = P[0]; await p.page.goto(BASE + '#c-' + C); await settle(p.page, 2500);
  if (await has(p, 'showRep')) await clickA(p, 'showRep', null, { wait: 2000 });
  if (!(await has(p, 'clCopy'))) { await shot(p, 'no-cl'); throw new Error('بطاقة Claude غير ظاهرة'); }
  await p.page.locator('[data-a="clCopy"]').first().scrollIntoViewIfNeeded(); await shot(p, 'claude-box');
  await p.page.evaluate(() => { window.__cl = ''; try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async v => { window.__cl = v } }, configurable: true }) } catch (e) { } }); await p.page.locator('[data-a="clCopy"]').first().evaluate(el => el.click()); await settle(p.page, 800); const t = await p.page.evaluate(() => window.__cl || ''); LOG.steps.push({ name: 'نص Claude: ' + t.length + ' حرفاً', ok: t.length > 300 && /جدارة/.test(t), ms: 0, note: t.slice(0, 1500) });
  await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 2500); await clickA(owner, 'adt', 'ppl', { wait: 1500 }); await clickA(owner, 'pplT', 'int', { wait: 2000 }); await shot(owner, 'int-tab');
});

await step('المشارك 1: طلب مساندة في الخطة', async () => {
  const p = P[0]; await p.page.goto(BASE + '#c-' + C); await settle(p.page, 3000);
  if (!(await has(p, 'hlpO'))) { await shot(p, 'no-hlp'); throw new Error('رابط طلب المساندة غير ظاهر'); }
  await clickA(p, 'hlpO', null, { wait: 600 }); const b = p.page.locator('[data-a="ckSet"][data-f="k"][data-v="fac"]').first(); await b.evaluate(el => el.click()); await settle(p.page, 400);
  await p.page.locator('#hlpT').fill('أحتاج مساعدة في التعامل مع رفض الفريق للفكرة'); await p.page.locator('#hlpF button:not([type])').first().click(); await settle(p.page, 2500); await shot(p, 'hlp-sent');
  const t = await p.page.locator('#app').innerText(); if (!/أرسلت طلب مساندة/.test(t)) throw new Error('لم يُرسل الطلب');
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 3000); await clickA(owner, 'ftab', 'ov', { wait: 1500 }); const ot = await owner.page.locator('#app').innerText(); await shot(owner, 'fac-help');
  LOG.steps.push({ name: 'الميسّر يرى طلب المساندة', ok: /طلبات مساندة/.test(ot), ms: 0 });
});

await step('الميسّر: التقرير والخطة لمشارك', async () => {
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 3000); await clickA(owner, 'ftab', 'rep', { wait: 1500 });
  const b = owner.page.locator('[data-a="repV"]').first(); if (!(await b.count())) throw new Error('لا زر التقرير والخطة');
  let hit = false; for (let i = 0; i < await owner.page.locator('[data-a="repV"]').count(); i++) { await owner.page.locator('[data-a="repV"]').nth(i).evaluate(el => el.click()); await settle(owner.page, 2500); const t = await owner.page.locator('.popw').innerText().catch(() => ''); if (/اعتمدها/.test(t)) { hit = true; await shot(owner, 'fac-rep-plan'); break } await owner.page.locator('[data-a="repVX"]').first().evaluate(el => el.click()).catch(() => {}); await sleep(400) }
  if (!hit) throw new Error('لم تظهر خطة معتمدة لأي مشارك');
  await owner.page.locator('[data-a="repVX"]').first().evaluate(el => el.click()).catch(() => {}); await sleep(500);
  if (!/قبلي/.test(await owner.page.locator('.ctlF').filter({ hasText: 'لوحة النتائج' }).innerText())) await clickA(owner, 'resTg', null, { wait: 1500 }); const rt = await owner.page.locator('.ctlF').filter({ hasText: 'لوحة النتائج' }).innerText();
  LOG.steps.push({ name: 'لوحة النتائج: خلاصة ملونة وعمود الفجوة', ok: /الفجوة/.test(rt) && /(قوة مؤكدة|في نموّ|أولوية تطوير|أولوية عالية|أولوية متوسطة)/.test(rt), ms: 0, err: rt.slice(0, 160) }); await shot(owner, 'res-board'); const JR0 = await owner.page.locator('.jph').count();
  await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 3000); await owner.page.locator('[data-a="adt"][data-k="rep"]').first().evaluate(el => el.click()); await settle(owner.page, 1500);
  if (!(await owner.page.locator('[data-a="repV"]').count())) await clickA(owner, 'resTg', null, { wait: 1500 });
  await owner.page.locator('.jname[data-a="repV"]').first().click(); await settle(owner.page, 2500);
  const at = await owner.page.locator('.popw').innerText().catch(() => ''); await owner.page.screenshot({ path: OUT + '/side-panel.jpg', type: 'jpeg', quality: 80 }).catch(() => {}); await shot(owner, 'adm-rep-popup');
  LOG.steps.push({ name: 'لوحة الإدارة: الضغط على الاسم يفتح تقرير المشارك', ok: /تقرير المشارك/.test(at) && /الملخص/.test(at), ms: 0, err: at.slice(0, 120) });
  LOG.steps.push({ name: 'أنماط الجدارات في تقرير المشارك', ok: /(نمو مؤكد|نقطة عمياء|قوة لا يراها في نفسه|قوة مؤكدة|جدارة أغفلها|أولوية تطوير|في نموّ)/.test(at), ms: 0, note: (at.match(/(نمو مؤكد|نقطة عمياء|قوة لا يراها في نفسه|قوة مؤكدة|جدارة أغفلها|أولوية تطوير|في نموّ)[^\n]{0,80}/g) || []).slice(0, 4).join(' | ') });
  await owner.page.locator('[data-a="repVX"]').first().evaluate(el => el.click()).catch(() => {});
  await owner.page.locator('[data-a="adt"][data-k="jrn"]').first().evaluate(el => el.click()); await settle(owner.page, 1500);
  const sg = await owner.page.locator('#app').innerText(); await shot(owner, 'stg-events');
  LOG.steps.push({ name: 'إدارة المراحل: الأحداث والطوارئ مرتّبة على الجولات', ok: /الأحداث والطوارئ في الجولات/.test(sg) && /حمّى شديدة/.test(sg) && /الجولة 7/.test(sg), ms: 0, err: sg.slice(0, 120) });
  await owner.page.locator('[data-a="adt"][data-k="jrn"]').first().evaluate(el => el.click()); await settle(owner.page, 1500);
  await owner.page.locator('[data-a="rjPh"][data-k="1"]').first().evaluate(el => el.click()).catch(() => {}); await settle(owner.page, 800);
  await owner.page.locator('[data-a="rjTool"]').first().evaluate(el => el.click()).catch(() => {}); await settle(owner.page, 1500);
  const tl = await owner.page.locator('.rjtool').count(); await shot(owner, 'mgmt-tool');
  LOG.steps.push({ name: 'إدارة الدفعة: أداة تعديل داخل الخطوة', ok: tl > 0, ms: 0 });
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 3000); await clickA(owner, 'ftab', 'jrn', { wait: 1500 });
  const rvLeft = await owner.page.locator('[data-rvw]').count(); LOG.steps.push({ name: 'تقرير المشارك يُغلق عند الانتقال إلى صفحة أخرى', ok: rvLeft === 0, ms: 0 });
  await owner.page.locator('#rjD summary').first().click().catch(() => {}); await settle(owner.page, 1500);
  const fj = await owner.page.locator('#rjD').innerText().catch(() => ''); await shot(owner, 'fac-steps');
  LOG.steps.push({ name: 'الميسّر: خطوات الدفعة ومراحلها', ok: /تجهيز الدفعة/.test(fj) && /يوم الورشة/.test(fj), ms: 0, err: fj.slice(0, 120) });
  // التكليف من الفريق المتاح والتحقق من الجمع بين الأدوار
  try {
    await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 2500); await clickA(owner, 'adt', 'set', { wait: 1200 }); await clickA(owner, 'setT', 'team', { wait: 2500 });
    const sels = owner.page.locator('select.tpsel'); const ns = await sels.count();
    let picked = false;
    if (ns >= 2) {
      const pick = async (sl) => { const v = await sl.evaluate(el => { const o = [...el.querySelectorAll('optgroup')].find(g => g.label === 'المشرف العام'); const op = o && o.querySelector('option'); return op ? op.value : ''; }); if (v) { await sl.selectOption(v); await settle(owner.page, 800); return true } return false };
      picked = await pick(owner.page.locator('select.tpsel[data-s="f"]')) && await pick(owner.page.locator('select.tpsel[data-s="c"]'));
    }
    const fe = await owner.page.locator('#fe').inputValue().catch(() => ''), ce = await owner.page.locator('#ce').inputValue().catch(() => '');
    LOG.steps.push({ name: 'التكليف من الفريق المتاح يملأ بيانات الميسّر والمنسّق', ok: picked && !!fe && fe === ce, ms: 0, err: `sels=${ns} fe=${fe} ce=${ce}` });
    for (const [n, ph] of [['#fn', '#fp'], ['#cn', '#cp']]) { if (!(await owner.page.locator(n).inputValue().catch(() => ''))) await owner.page.locator(n).fill('صفوان'); if (!(await owner.page.locator(ph).inputValue().catch(() => ''))) await owner.page.locator(ph).fill('0500000000'); }
    await owner.page.locator('#teamF button.teal').first().click(); await settle(owner.page, 2500);
    const cb = await owner.page.locator('#app').innerText(); await shot(owner, 'role-clash');
    LOG.steps.push({ name: 'تنبيه الجمع بين دورين قبل الحفظ', ok: /شخص واحد في أكثر من دور/.test(cb), ms: 0, err: cb.slice(0, 100) });
    await clickA(owner, 'rcOk', null, { wait: 3000 });
    const t2 = await owner.page.locator('#app').innerText();
    LOG.steps.push({ name: 'الحفظ بعد تأكيد الجمع بين الأدوار', ok: !/شخص واحد في أكثر من دور/.test(t2), ms: 0 });
  } catch (e) { LOG.steps.push({ name: 'التكليف من المتاح', ok: false, ms: 0, err: String(e).slice(0, 200) }) }
  // التأجيل: تعليق لقاء المتابعة ثم تحديد موعد جديد له
  try {
    await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 2500); await clickA(owner, 'adt', 'jrn', { wait: 1500 });
    await clickA(owner, 'ppK', 'fu', { wait: 1000 });
    await owner.page.locator('input[name="ppM"][value="hold"]').check(); await settle(owner.page, 800);
    await owner.page.locator('#ppWhy').fill('ظرف طارئ'); await owner.page.locator('#ppF button.pri').click(); await settle(owner.page, 3000);
    const h1 = await owner.page.locator('#app').innerText(); await shot(owner, 'pp-hold');
    LOG.steps.push({ name: 'تعليق لقاء المتابعة لقرار لاحق', ok: /معلّق: لقاء المتابعة/.test(h1), ms: 0, err: h1.slice(0, 120) });
    await clickA(owner, 'ppK', 'fu', { wait: 1000 });
    const nd = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
    await owner.page.locator('#ppD').fill(nd); await owner.page.locator('#ppF button.pri').click(); await settle(owner.page, 3000);
    const h2 = await owner.page.locator('#app').innerText(); await shot(owner, 'pp-date');
    LOG.steps.push({ name: 'تحديد موعد جديد يرفع التعليق', ok: !/معلّق: لقاء المتابعة/.test(h2), ms: 0, err: h2.slice(0, 120) });
  } catch (e) { LOG.steps.push({ name: 'التأجيل', ok: false, ms: 0, err: String(e).slice(0, 200) }) }
  await owner.page.goto(BASE + '#a-' + C); await settle(owner.page, 2500);
  const jr = JR0; LOG.steps.push({ name: 'مسار المراحل الثلاث في الجدول: ' + jr, ok: jr >= 3, ms: 0 });
});
await step('بعد الجولات: المشارك والميسّر والمدير', async () => {
  for (const p of P) { await p.page.goto(BASE + '#c-' + C); }
  await settle(P[0].page, 3000); await shot(P[0], 'end-home'); await dump(P[0], 'end-home');
  await P[0].page.goto(BASE + '#t-' + C + '-1'); await settle(P[0].page, 2500); await shot(P[0], 'end-table'); await dump(P[0], 'end-table');
  await owner.page.goto(BASE + '#f-' + C); await settle(owner.page, 2500); await shot(owner, 'fac-end'); await dump(owner, 'fac-end');
  await owner.page.goto(BASE + '#o-' + C); await settle(owner.page, 2500); await shot(owner, 'obs-end'); await dump(owner, 'obs-end');
});

fs.writeFileSync(`${OUT}/log.json`, JSON.stringify({ C, ...LOG }, null, 1));
console.log('steps', LOG.steps.filter(s => s.ok).length, '/', LOG.steps.length, 'errors', LOG.errors.length);
for (const e of LOG.errors.slice(0, 30)) console.log('ERR', e.who, e.kind, e.msg.slice(0, 200));
await browser.close();
