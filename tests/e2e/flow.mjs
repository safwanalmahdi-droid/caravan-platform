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
  const f = `${String(++shotN).padStart(3, '0')}-${a.name}-${label}.png`.replace(/[^\w.\-]/g, '_');
  try { await a.page.screenshot({ path: `${OUT}/${f}`, fullPage: true }); } catch (e) { }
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
  await loc.click({ timeout: opts.timeout || 6000 }); await settle(a.page, opts.wait || 1500);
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
});

for (const [k, h] of [['fac', '#f-'], ['obs', '#o-'], ['coord', '#k-'], ['vis', '#v-']]) {
  await step('شاشة ' + k + ' للمالك', async () => {
    await owner.page.goto(BASE + h + C); await settle(owner.page, 2500); await shot(owner, k); await dump(owner, k);
  });
}

const p1 = await actor('p1', { mobile: true });
await step('دخول المشارك من رابط الدفعة', async () => {
  await p1.page.goto(BASE + '#c-' + C); await settle(p1.page, 3500); await shot(p1, 'landing'); await dump(p1, 'landing');
});

await step('لوحة المشرف العام', async () => { await owner.page.goto(BASE + '#s'); await settle(owner.page, 2500); await shot(owner, 'sup'); await dump(owner, 'sup'); });

fs.writeFileSync(`${OUT}/log.json`, JSON.stringify({ C, ...LOG }, null, 1));
console.log('steps', LOG.steps.filter(s => s.ok).length, '/', LOG.steps.length, 'errors', LOG.errors.length);
await browser.close();
