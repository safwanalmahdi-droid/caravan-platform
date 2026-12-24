// اختبارات قواعد الوصول (تعمل على محاكي Firestore في GitHub Actions)
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where } from 'firebase/firestore';

const OWNER = fs.readFileSync('firestore.rules', 'utf8').match(/OWNERS\(\) \{ return \['([^']+)'/)[1];
let env;
const C = 'AB12C', C2 = 'ZZ99Z';
const as = {
  owner: () => env.authenticatedContext('o1', { email: OWNER, email_verified: true }).firestore(),
  fac: () => env.authenticatedContext('f1', { email: 'fac@x.com', email_verified: true }).firestore(),
  facUnverified: () => env.authenticatedContext('f2', { email: 'fac@x.com', email_verified: false }).firestore(),
  stranger: () => env.authenticatedContext('g1', { email: 'who@x.com', email_verified: true }).firestore(),
  p1: () => env.authenticatedContext('p1', { firebase: { sign_in_provider: 'anonymous' } }).firestore(),
  p2: () => env.authenticatedContext('p2', { firebase: { sign_in_provider: 'anonymous' } }).firestore(),
  anon: () => env.unauthenticatedContext().firestore(),
  vis: () => env.authenticatedContext('v1', { email: 'vis@x.com', email_verified: true }).firestore(),
};

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-caravan', firestore: { rules: fs.readFileSync('firestore.rules', 'utf8') } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'cfg/' + C), { name: 'دفعة', tables: 2 });
    await setDoc(doc(db, 'cfg/' + C2), { name: 'أخرى', tables: 2 });
    await setDoc(doc(db, 'staff/fac@x.com'), { cohorts: [C] });
    await setDoc(doc(db, 'people/p1'), { name: 'م1', email: 'p1@x.com', cohorts: [C] });
    await setDoc(doc(db, `people/p1/c/${C}`), { r: 1 });
    await setDoc(doc(db, `people/p1/rep/${C}`), { ok: 1 });
    await setDoc(doc(db, `people/p1/ntf/n1`), { text: 'x', read: false });
    await setDoc(doc(db, `cohorts/${C}/tables/1`), { r: 1 });
    await setDoc(doc(db, `obs/${C}/cfg/team`), { fac: { email: 'fac@x.com' } });
    await setDoc(doc(db, `obs/${C2}/cfg/team`), { fac: { email: 'other@x.com' } });
    await setDoc(doc(db, 'intk/1'), { st: 'new' });
    await setDoc(doc(db, 'sys/secrets'), { jotformKey: 'k' });
    await setDoc(doc(db, `cfg/${C}/pre/abc`), { ct: 'x' });
  });
});

test('بلا دخول: لا شيء', async () => {
  await assertFails(getDoc(doc(as.anon(), 'cfg/' + C)));
  await assertFails(getDoc(doc(as.anon(), `cohorts/${C}/tables/1`)));
});

test('المشارك: بياناته فقط', async () => {
  const db = as.p1();
  await assertSucceeds(getDoc(doc(db, 'people/p1')));
  await assertSucceeds(setDoc(doc(db, `people/p1/c/${C}`), { r: 2 }));
  await assertFails(getDoc(doc(db, 'people/p2')));
  await assertFails(getDocs(collection(db, 'people')));
  await assertFails(setDoc(doc(db, `people/p1/rep/${C}`), { ok: 2 }));     // التقرير يعتمده الفريق
  await assertSucceeds(getDoc(doc(db, `people/p1/rep/${C}`)));
  await assertSucceeds(updateDoc(doc(db, 'people/p1/ntf/n1'), { read: true }));
  await assertFails(updateDoc(doc(db, 'people/p1/ntf/n1'), { text: 'غيّرته' }));
});

test('المشارك: إعدادات الدفعة قراءة فقط، والقبول لا يكتبه بنفسه', async () => {
  const db = as.p1();
  await assertSucceeds(getDoc(doc(db, 'cfg/' + C)));
  await assertFails(getDocs(collection(db, 'cfg')));
  await assertFails(updateDoc(doc(db, 'cfg/' + C), { tables: 9 }));
  await assertFails(setDoc(doc(db, `cfg/${C}/adm/p1`), { s: 'ok' }));
  await assertSucceeds(getDoc(doc(db, `cfg/${C}/adm/p1`)));
  await assertFails(getDoc(doc(db, `cfg/${C}/adm/p2`)));
  await assertSucceeds(getDoc(doc(db, `cfg/${C}/pre/abc`)));             // برمز الدعوة
  await assertFails(getDocs(collection(db, `cfg/${C}/pre`)));
});

test('المشارك: بيانات المحاكاة لدفعته فقط', async () => {
  await assertSucceeds(getDoc(doc(as.p1(), `cohorts/${C}/tables/1`)));
  await assertSucceeds(setDoc(doc(as.p1(), `cohorts/${C}/tables/1/moves/m1`), { t: 1 }));
  await assertFails(getDoc(doc(as.p2(), `cohorts/${C}/tables/1`)));      // غير مسجّل في الدفعة
  await assertSucceeds(setDoc(doc(as.p2(), `cohorts/${C}/on/p2`), { t: 1 }));  // حضوره فقط
  await assertFails(setDoc(doc(as.p2(), `cohorts/${C}/on/p1`), { t: 1 }));
});

test('المشارك: لا يصل للملاحظة ولا لطلبات الاهتمام ولا للأسرار', async () => {
  const db = as.p1();
  await assertFails(getDoc(doc(db, `obs/${C}/cfg/team`)));
  await assertFails(getDoc(doc(db, 'obs/_mgr')));
  await assertFails(getDoc(doc(db, 'intk/1')));
  await assertFails(getDoc(doc(db, 'sys/secrets')));
  await assertFails(setDoc(doc(db, 'staff/p1@x.com'), { cohorts: [C] }));
});

test('الميسّر: دفعته فقط', async () => {
  const db = as.fac();
  await assertSucceeds(getDoc(doc(db, `obs/${C}/cfg/team`)));
  await assertSucceeds(setDoc(doc(db, `obs/${C}/r/x`), { v: 1 }));
  await assertSucceeds(setDoc(doc(db, `cfg/${C}/adm/p1`), { s: 'ok' }));
  await assertSucceeds(getDocs(query(collection(db, 'people'), where('cohorts', 'array-contains', C))));
  await assertSucceeds(getDoc(doc(db, `cohorts/${C}/tables/1`)));
  await assertFails(getDoc(doc(db, `obs/${C2}/cfg/team`)));
  await assertFails(setDoc(doc(db, `cfg/${C2}/adm/p1`), { s: 'ok' }));
  await assertFails(getDoc(doc(db, 'intk/1')));
  await assertFails(getDoc(doc(db, 'sys/secrets')));
  await assertFails(setDoc(doc(db, 'staff/fac@x.com'), { cohorts: [C, C2] }));   // لا يوسّع صلاحيته
  await assertSucceeds(getDoc(doc(db, 'staff/fac@x.com')));
});

test('بريد غير موثّق أو غير مسجّل: لا صلاحية فريق', async () => {
  await assertFails(getDoc(doc(as.facUnverified(), `obs/${C}/cfg/team`)));
  await assertFails(getDoc(doc(as.stranger(), `obs/${C}/cfg/team`)));
  await assertFails(getDocs(collection(as.stranger(), 'people')));
});

test('المالك: كل شيء', async () => {
  const db = as.owner();
  await assertSucceeds(getDoc(doc(db, 'intk/1')));
  await assertSucceeds(setDoc(doc(db, 'sys/secrets'), { jotformKey: 'z' }));
  await assertSucceeds(setDoc(doc(db, 'staff/new@x.com'), { cohorts: [C2] }));
  await assertSucceeds(getDoc(doc(db, `obs/${C2}/cfg/team`)));
  await assertSucceeds(setDoc(doc(db, 'obs/_mgr'), { emails: ['m@x.com'] }));
  await assertSucceeds(setDoc(doc(db, 'cfg/NEW01'), { name: 'جديدة' }));
});

test('مدير مضاف في obs/_mgr يعامل كمالك', async () => {
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'obs/_mgr'), { emails: ['m@x.com'] }); });
  const db = env.authenticatedContext('m1', { email: 'm@x.com', email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(db, 'intk/1')));
});

test('مدير البرنامج (مضاف من المشرف العام): البرنامج كاملاً دون إدارة المدراء والإعدادات', async () => {
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'mgrs/mgr2@x.com'), { name: 'مدير', by: OWNER, t: 1 }); });
  const db = env.authenticatedContext('m2', { email: 'mgr2@x.com', email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(db, 'intk/1')));
  await assertSucceeds(getDoc(doc(db, `obs/${C2}/cfg/team`)));
  await assertSucceeds(setDoc(doc(db, 'cfg/NEW02'), { name: 'دفعة' }));
  await assertSucceeds(getDoc(doc(db, 'sys/secrets')));                     // يقرأ مفتاح Jotform لتعمل الطلبات
  await assertFails(setDoc(doc(db, 'sys/secrets'), { jotformKey: 'z' }));    // ولا يغيّره
  await assertFails(setDoc(doc(db, 'mgrs/new@x.com'), { name: 'x' }));       // ولا يضيف مدراء
  await assertFails(setDoc(doc(db, 'obs/_mgr'), { emails: ['new@x.com'] }));
  await assertSucceeds(setDoc(doc(db, 'audit/a1'), { by: 'mgr2@x.com', what: 'حذف دفعة', t: 1 }));
  await assertFails(setDoc(doc(db, 'audit/a2'), { by: 'other@x.com', what: 'x', t: 1 }));
  await assertFails(getDoc(doc(db, 'audit/a1')));
});

test('المشرف العام: إدارة المدراء والإعدادات والسجل', async () => {
  const db = as.owner();
  await assertSucceeds(setDoc(doc(db, 'mgrs/new@x.com'), { name: 'جديد', by: OWNER, t: 1 }));
  await assertSucceeds(getDocs(collection(db, 'mgrs')));
  await assertSucceeds(setDoc(doc(db, 'audit/s1'), { by: OWNER, what: 'أضاف مديراً', t: 1 }));
  await assertSucceeds(getDocs(collection(db, 'audit')));
});

test('غير المدراء لا يرون قائمة المدراء ولا السجل', async () => {
  await assertFails(getDocs(collection(as.fac(), 'mgrs')));
  await assertFails(getDocs(collection(as.p1(), 'mgrs')));
  await assertFails(getDocs(collection(as.fac(), 'audit')));
  await assertFails(setDoc(doc(as.p1(), 'audit/x'), { by: '', what: 'x', t: 1 }));
});

test('إعدادات المنصة: يقرؤها من يحتاجها ويغيّرها المشرف العام وحده', async () => {
  await env.withSecurityRulesDisabled(async ctx => { const d = ctx.firestore(); await setDoc(doc(d, 'conf/pub'), { contact: 'a@x.com' }); await setDoc(doc(d, 'conf/team'), { tpl: { sig: 'x' } }); });
  await assertSucceeds(getDoc(doc(as.p1(), 'conf/pub')));
  await assertFails(getDoc(doc(as.p1(), 'conf/team')));
  await assertFails(getDoc(doc(as.anon(), 'conf/pub')));
  await assertSucceeds(getDoc(doc(as.fac(), 'conf/team')));
  await assertFails(setDoc(doc(as.fac(), 'conf/team'), { tpl: {} }));
  await assertFails(setDoc(doc(as.p1(), 'conf/pub'), { maint: { on: true } }));
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'mgrs/mgr3@x.com'), { name: 'م' }); });
  const mgr = env.authenticatedContext('m3', { email: 'mgr3@x.com', email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(mgr, 'conf/team')));
  await assertFails(setDoc(doc(mgr, 'conf/pub'), { contact: 'b@x.com' }));
  await assertFails(getDocs(collection(mgr, 'confh')));
  const su = as.owner();
  await assertSucceeds(setDoc(doc(su, 'conf/pub'), { contact: 'b@x.com', maint: { on: false, msg: '' } }));
  await assertSucceeds(setDoc(doc(su, 'confh/h1'), { doc: 'pub', before: {}, after: {}, by: OWNER, t: 1 }));
  await assertSucceeds(getDocs(collection(su, 'confh')));
});

test('منع المشاركة المتكررة: البصمات وطلبات الإعادة والسماح', async () => {
  const p2 = as.p2(), o = as.owner(), f = as.fac();
  await assertSucceeds(setDoc(doc(p2, 'seen/h1'), { u: 'p2', C, t: 1 }));
  await assertFails(setDoc(doc(p2, 'seen/h2'), { u: 'p1', C, t: 1 }));
  await assertSucceeds(getDoc(doc(as.p1(), 'seen/h1')));
  await assertFails(updateDoc(doc(p2, 'seen/h1'), { C: C2 }));
  await assertFails(getDocs(collection(p2, 'seen')));
  await assertSucceeds(setDoc(doc(p2, `dupreq/${C}_p2`), { u: 'p2', C, name: 'x', prev: C2 }));
  await assertFails(setDoc(doc(p2, `dupreq/${C}_p1`), { u: 'p1', C, name: 'x' }));
  await assertFails(getDocs(collection(f, 'dupreq')));
  await assertFails(getDoc(doc(f, `dupreq/${C}_p2`)));
  await assertSucceeds(getDocs(collection(o, 'dupreq')));
  await assertFails(setDoc(doc(f, `rejoin/${C}_u_p2`), { t: 1 }));
  await assertFails(setDoc(doc(p2, `rejoin/${C}_u_p2`), { t: 1 }));
  await assertSucceeds(setDoc(doc(o, `rejoin/${C}_u_p2`), { t: 1 }));
  await assertSucceeds(getDoc(doc(p2, `rejoin/${C}_u_p2`)));
});

test('المراسلة الخاصة: يقرؤها طرفاها وفريق الدفعة فقط', async () => {
  const p1 = as.p1(), p2 = as.p2(), f = as.fac(), s = as.stranger();
  const ref = doc(p1, 'dm/m1');
  await assertSucceeds(setDoc(ref, { C, T: 1, pair: ['p1', 'px'], from: 'p1', to: 'px', x: 'مرحباً' }));
  await assertFails(setDoc(doc(p1, 'dm/m2'), { C, T: 1, pair: ['p2', 'px'], from: 'p2', to: 'px', x: 'x' }));
  await assertFails(setDoc(doc(p1, 'dm/m3'), { C, T: 1, pair: ['p1', 'px'], from: 'p1', to: 'px', x: 'x'.repeat(401) }));
  await assertSucceeds(getDocs(query(collection(p1, 'dm'), where('pair', 'array-contains', 'p1'))));
  await assertFails(getDoc(doc(p2, 'dm/m1')));
  await assertFails(getDocs(collection(p2, 'dm')));
  await assertSucceeds(getDocs(query(collection(f, 'dm'), where('C', '==', C))));
  await assertFails(getDocs(query(collection(s, 'dm'), where('C', '==', C))));
  await assertFails(updateDoc(doc(p1, 'dm/m1'), { x: 'تعديل' }));
});

test('تقييم الزملاء: يكتبه المشارك لنفسه، ولا يقرؤه زملاؤه، ويقرؤه فريق الدفعة', async () => {
  const p1 = as.p1(), p2 = as.p2(), f = as.fac(), s = as.stranger();
  await assertSucceeds(setDoc(doc(p1, `peer/${C}_1_p1`), { C, T: 1, u: 'p1', r: { doc: { c1: 3 } } }));
  await assertFails(setDoc(doc(p1, `peer/${C}_1_p2`), { C, T: 1, u: 'p2' }));
  await assertFails(setDoc(doc(p2, `peer/${C}_1_p2`), { C, T: 1, u: 'p2' }));
  await assertSucceeds(getDoc(doc(p1, `peer/${C}_1_p1`)));
  await assertFails(getDoc(doc(p2, `peer/${C}_1_p1`)));
  await assertSucceeds(getDoc(doc(f, `peer/${C}_1_p1`)));
  await assertSucceeds(getDocs(query(collection(f, 'peer'), where('C', '==', C))));
  await assertFails(getDocs(query(collection(s, 'peer'), where('C', '==', C))));
  await assertFails(getDocs(collection(p1, 'peer')));
});

test('الزائر: يطّلع على الدفعات والإعدادات والأرقام المجمّعة، ولا يقرأ الأشخاص ولا يكتب', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'vis/vis@x.com'), { t: 1 });
    await setDoc(doc(db, `cohorts/${C}/tables/1`), { round: 2 });
    await setDoc(doc(db, `cohorts/${C}/tables/1/seats/lead`), { name: 'س' });
    await setDoc(doc(db, `cstat/${C}`), { reg: 3 });
    await setDoc(doc(db, 'conf/team'), { tpl: {} });
  });
  const v = as.vis(), s = as.stranger(), o = as.owner();
  await assertSucceeds(getDocs(collection(v, 'cfg')));
  await assertFails(getDocs(collection(s, 'cfg')));
  await assertSucceeds(getDoc(doc(v, `cohorts/${C}/tables/1`)));
  await assertFails(getDoc(doc(v, `cohorts/${C}/tables/1/seats/lead`)));
  await assertSucceeds(getDoc(doc(v, `cstat/${C}`)));
  await assertFails(getDoc(doc(s, `cstat/${C}`)));
  await assertSucceeds(getDoc(doc(v, 'conf/team')));
  await assertFails(getDoc(doc(v, 'sys/secrets')));
  await assertFails(getDocs(collection(v, 'people')));
  await assertFails(getDocs(collection(v, 'audit')));
  await assertFails(updateDoc(doc(v, 'cfg/' + C), { name: 'x' }));
  await assertFails(setDoc(doc(v, `cstat/${C}`), { reg: 9 }));
  await assertFails(setDoc(doc(v, 'vis/other@x.com'), { t: 1 }));
  await assertSucceeds(setDoc(doc(o, 'vis/other@x.com'), { t: 1 }));
  await assertSucceeds(getDoc(doc(v, 'vis/vis@x.com')));
  await assertFails(getDocs(collection(v, 'vis')));
});

test('الزائر: تنتهي صلاحيته بانتهاء مدته', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'vis/vis@x.com'), { t: 1, exp: Date.now() - 1000 });
    await setDoc(doc(db, `cstat/${C}`), { reg: 3 });
  });
  const v = as.vis();
  await assertFails(getDoc(doc(v, `cstat/${C}`)));
  await assertFails(getDocs(collection(v, 'cfg')));
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'vis/vis@x.com'), { t: 1, exp: Date.now() + 86400000 }); });
  await assertSucceeds(getDoc(doc(v, `cstat/${C}`)));
});

test('الزائر بدفعات محددة: يرى دفعاته فقط', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'vis/vis@x.com'), { t: 1, cohorts: ['AAAAA'] });
    await setDoc(doc(db, 'cstat/AAAAA'), { reg: 1 });
    await setDoc(doc(db, 'cstat/BBBBB'), { reg: 2 });
    await setDoc(doc(db, 'cohorts/AAAAA/tables/1'), { round: 1 });
    await setDoc(doc(db, 'cohorts/BBBBB/tables/1'), { round: 1 });
  });
  const v = as.vis();
  await assertSucceeds(getDoc(doc(v, 'cstat/AAAAA')));
  await assertFails(getDoc(doc(v, 'cstat/BBBBB')));
  await assertSucceeds(getDoc(doc(v, 'cohorts/AAAAA/tables/1')));
  await assertFails(getDoc(doc(v, 'cohorts/BBBBB/tables/1')));
  await assertFails(getDocs(collection(v, 'cfg')));
});

test('مدير دفعات محددة: يدير دفعاته فقط، ولا يرى طلبات الاهتمام ولا ينشئ دفعات', async () => {
  const mctx = () => env.authenticatedContext('m2', { email: 'm2@x.com', email_verified: true }).firestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'mgrs/m2@x.com'), { t: 1, cohorts: ['AAAAA'] });
    await setDoc(doc(db, 'cfg/AAAAA'), { name: 'أ' });
    await setDoc(doc(db, 'cfg/BBBBB'), { name: 'ب' });
    await setDoc(doc(db, 'intk/1'), { st: 'new' });
    await setDoc(doc(db, 'cstat/AAAAA'), { reg: 1 });
    await setDoc(doc(db, 'cstat/BBBBB'), { reg: 2 });
  });
  const m = mctx();
  await assertSucceeds(updateDoc(doc(m, 'cfg/AAAAA'), { name: 'أأ' }));
  await assertFails(updateDoc(doc(m, 'cfg/BBBBB'), { name: 'بب' }));
  await assertFails(setDoc(doc(m, 'cfg/CCCCC'), { name: 'ج' }));
  await assertSucceeds(setDoc(doc(m, 'cohorts/AAAAA/tables/1'), { round: 1 }));
  await assertFails(setDoc(doc(m, 'cohorts/BBBBB/tables/1'), { round: 1 }));
  await assertFails(getDoc(doc(m, 'intk/1')));
  await assertSucceeds(getDoc(doc(m, 'cstat/AAAAA')));
  await assertFails(getDoc(doc(m, 'cstat/BBBBB')));
  await assertFails(setDoc(doc(m, 'mgrs/z@x.com'), { t: 1 }));
});
