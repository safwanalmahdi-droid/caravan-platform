/**
 * قافلة الربع الخالي · الخادم اليومي (Google Apps Script)
 * يعمل مرة يومياً دون أن يكون أحد متصلاً بالمنصة، فيرسل ما حان وقته:
 *  - فتح المتابعة والتقييم بعد أربعة أشهر، وتذكيرها بعد أسبوع
 *  - التذكير الأسبوعي بخطة التحسين (الأيام 7 و14 و21 و28 بعد الورشة)
 *  - التذكير بالتقييم الذاتي القبلي قبل الورشة بيومين، وبموعد الورشة واللقاءين قبلها بيوم
 * يكتب الإشعار في المنصة ويرسل بريداً من حساب Google الذي يملك هذا السكربت،
 * ويسجّل كل إرسال في سجل الدفعة نفسه (obs/{C}/auto) فلا يتكرر مع إرسال المنصة.
 * لا يحتاج مفاتيح ولا كلمات مرور: يستخدم صلاحية حسابك على مشروع Firebase.
 */
const PROJECT = 'caravan-rub';
const APP = 'https://caravan-rub.web.app/app/';
const FROM = '';                     // بريد الإرسال (عنوان مضاف في Gmail «إرسال بريد باسم»). فارغ = بريد صاحب السكربت
const MAX_MAIL_PER_RUN = 400;          // سقف أمان لكل تشغيل
const DB = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/* الإرسال: من FROM إن كان عنواناً مضافاً في Gmail «إرسال بريد باسم»، وإن رفضه Gmail يُرسل من بريد صاحب السكربت */
function send_(to, subj, body) {
  const o = { htmlBody: mailHTML_(subj, body), name: 'قافلة الربع الخالي' };
  if (FROM) { try { GmailApp.sendEmail(to, subj, body, Object.assign({}, o, { from: FROM, replyTo: FROM })); return; } catch (e) { Logger.log('تعذّر الإرسال من ' + FROM + ' (أضِفه في Gmail ← الإعدادات ← الحسابات ← إرسال بريد باسم): ' + e); } }
  GmailApp.sendEmail(to, subj, body, o);
}

/* ===== التشغيل ===== */
function runDaily() { return run_(false); }
function dryRun() { return run_(true); }            // يعرض في السجل ما سيُرسل دون إرسال
function installDailyTrigger() {                     // شغّلها مرة واحدة
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'runDaily').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('runDaily').timeBased().everyDays(1).atHour(9).inTimezone('Asia/Riyadh').create();
  Logger.log('تم: سيعمل الخادم يومياً نحو التاسعة صباحاً بتوقيت الرياض.');
}
function sendTestEmail() {                           // يرسل بطاقة تجريبية إلى بريدك
  const me = Session.getActiveUser().getEmail();
  const subj = 'رسالة تجريبية · قافلة الربع الخالي';
  const body = 'السلام عليكم،\n\nهذه رسالة تجريبية من الخادم اليومي للمنصة.\n\nرابط المنصة: ' + APP + '\n\nفريق البرنامج';
  send_(me, subj, body);
  Logger.log('أُرسلت إلى ' + me);
}

function run_(dry) {
  const today = ymd_(new Date());
  const cohorts = list_('cfg').filter(c => /^[A-Z0-9]{5}$/.test(c.id) && !c.data.archived && !c.data.trial);
  const people = list_('people');
  let mgrs = []; try { mgrs = list_('mgrs').map(d => d.id).filter(e => /@/.test(e)); } catch (e) { }
  try { const me = Session.getEffectiveUser().getEmail(); if (me && mgrs.indexOf(me) < 0) mgrs.push(me); } catch (e) { }
  const recs = {};                                    // recs[C][uid] = بيانات المشارك في الدفعة
  queryGroup_('c').forEach(d => { const p = d.name.split('/'); const u = p[p.length - 3], C = p[p.length - 1]; (recs[C] = recs[C] || {})[u] = d.data; });
  let mails = 0, notes = 0; const report = [];
  cohorts.forEach(co => {
    const C = co.id, cfg = co.data;
    if (!cfg.autoRev) { report.push(C + ': الإشعارات الآلية غير معتمدة لهذه الدفعة'); return; }
    const on = k => !((cfg.autoOff || {})[k]);
    const ledDoc = get_(`obs/${C}/auto`) || {}; const mark = {};
    const HOLD = !!(cfg.hold && cfg.hold.on);   // الدفعة معلّقة: لا تذكيرات للمشاركين حتى يُحدَّد موعدها
    const sc = cfg.sched || {}, dd = sc.d && !sc.hold && !HOLD ? daysBetween_(today, sc.d) : null;   // أيام حتى الورشة (سالب بعدها)
    const fw = HOLD ? null : fuWin_(cfg), pm = HOLD || (cfg.pm || {}).hold ? {} : (cfg.pm || {}), fm = HOLD || (cfg.fm || {}).hold ? {} : (cfg.fm || {});
    const link = String(cfg.link || '').split('#')[0].replace(/\/$/, '') || APP.replace(/\/$/, '');
    const base = /\/app$/.test(link) ? link + '/' : link + '/app/';
    const nm = cfg.name || C;
    const out = [];
    const P = (k, u, id, text, subj) => { if (!on(k) || ledDoc[id] || mark[id]) return; out.push({ k, u, id, text, subj }); mark[id] = Date.now(); };
    people.filter(p => (p.data.cohorts || []).indexOf(C) >= 0).forEach(p => {
      const u = p.id, c = (recs[C] || {})[u] || {};
      if (cfg.admit === 'approval' && !c.adm && !c.role && !c.pre) { /* القبول يُفحص في المنصة */ }
      if (!c.pre && dd != null && dd >= 0 && dd <= 2) P('pre_rem', u, `a_pre_rem_${u}_${sc.d}`, 'تذكير: اقترب موعد الورشة ولم تكمل التقييم الذاتي القبلي بعد. إكماله شرط لاستحقاق الشهادة.', 'تذكير بالتقييم الذاتي القبلي');
      if (dd === 1) P('day_before', u, `a_day_before_${u}_${sc.d}`, `تذكير: الورشة غداً ${sc.d}${sc.f ? ' من ' + sc.f + ' إلى ' + (sc.t || '') : ''}.`, 'الورشة غداً');
        if (pm.d && pm.loc !== 'merged' && (pm.mode || 'att_rec') !== 'none' && daysBetween_(today, pm.d) === 1) P('pm_before', u, `a_pm_before_${u}_${pm.d}`, `تذكير: اللقاء القبلي التعريفي غداً ${pm.d}${pm.f ? ' من ' + pm.f + ' إلى ' + (pm.t || '') : ''} ${pm.loc === 'inperson' ? 'حضورياً' + (pm.venue ? ' في ' + pm.venue : '') + '.' : 'عن بُعد.' + (pm.link ? ' رابط اللقاء: ' + pm.link : '')}`, 'اللقاء القبلي غداً');
      if (fm.d && c.post && daysBetween_(today, fm.d) === 1) P('fm_before', u, `a_fm_before_${u}_${fm.d}`, `تذكير: لقاء المتابعة غداً ${fm.d}${fm.f ? ' من ' + fm.f + ' إلى ' + (fm.t || '') : ''} عن بُعد. احضر ومعك خطة التحسين.${fm.link ? ' رابط اللقاء: ' + fm.link : ''}`, 'لقاء المتابعة غداً');
      // خطة التحسين: تُحسب الأسابيع من يوم اعتماد المشارك خطته (planA.t)، وللدفعات السابقة من يوم الورشة
      const pa = c.planA, pl = pa && pa.plan ? pa.plan : (c.post && c.post.plan && c.post.plan[1] ? c.post.plan : null);
      const pd = pa && pa.t ? -Math.floor((Date.now() - pa.t) / 864e5) : dd;
      if (pl && pd != null && pd < 0) { const w = Math.floor(-pd / 7); if (w >= 1 && w <= 4 && pl[4 + w]) P('plan_w', u, `a_plan_w_${u}_${w}`, `الأسبوع ${w} من خطة التحسين: ${String(pl[4 + w]).slice(0, 300)}\nوإن احتجت مساندة (كوتشنج أو تواصلاً مع الميسّر) فاطلبها من صفحة رحلتك في المنصة.`, 'خطة التحسين · الأسبوع ' + w); }
      if (fw && c.post && !c.follow && today >= fw.a && today <= fw.b) {
        P('fol_open', u, `a_fol_open_${u}`, `مرّت أربعة أشهر على رحلتك في «${nm}». المتابعة والتقييم مفتوحة الآن حتى ${fw.b}، وتستغرق نحو 10 دقائق.`, 'المتابعة والتقييم مفتوحة');
        const op = ledDoc[`a_fol_open_${u}`]; if (op && Date.now() - op > 7 * 864e5) P('fol_rem', u, `a_fol_rem_${u}`, `تذكير: المتابعة والتقييم ما زالت مفتوحة حتى ${fw.b}، ورأيك يهمنا.`, 'تذكير بالمتابعة والتقييم');
      }
      out.filter(x => x.u === u && !x.em).forEach(x => x.em = p.data.email || '');
    });
    /* ما عُلّق (الدفعة أو لقاء) يُذكَّر به مدير البرنامج كل أسبوعين حتى يُحدَّد موعده */
    if (on('mgr_sched')) {
      const lb = { coh: 'الدفعة كاملة', day: 'يوم الورشة', pre: 'اللقاء القبلي', fu: 'لقاء المتابعة' };
      const H = HOLD ? ['coh'] : [['day', (cfg.sched || {}).hold], ['pre', (cfg.pm || {}).hold], ['fu', (cfg.fm || {}).hold]].filter(x => x[1]).map(x => x[0]);
      const since = (cfg.hold && cfg.hold.at) || ((cfg.ppLog || []).slice(-1)[0] || {}).at || 0;
      const wk = since ? Math.floor((Date.now() - since) / (14 * 864e5)) : 0;
      if (H.length && wk >= 1) {
        const id = `m_hold_${H.join('_')}_${wk}`;
        if (!ledDoc[id] && !mark[id]) { mgrs.forEach(em => out.push({ k: 'mgr_sched', u: '', em, mgr: 1, id: id + '_' + em, text: `في دفعة «${nm}» ما زال معلّقاً: ${H.map(k => lb[k]).join('، ')}، منذ ${wk * 2} أسابيع. حدّد الموعد الجديد من «إدارة الدفعة ← تأجيل» في المنصة.`, subj: 'موعد معلّق ينتظر قرارك' })); mark[id] = Date.now(); }
      }
    }
    /* تذكير مدير البرنامج بتحديد مواعيد ما بعد الورشة المتروكة للتحديد لاحقاً: قبل الموعد المتوقع بـ25 يوماً وبأسبوع */
    if (sc.d && on('mgr_sched')) {
      const fu = cfg.fu || {};
      const ex = d => { const x = new Date(sc.d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
      [['fm', fm.later && !fm.d, ex(30), 'لقاء المتابعة بعد 30 يوماً'], ['fu', fu.later && !fu.a, addMon_(sc.d, 4), 'المتابعة والتقييم بعد أربعة أشهر']].forEach(([k, need, exp, lbl]) => {
        if (!need) return; const left = daysBetween_(today, exp);
        if (left !== 25 && left !== 7) return;
        const id = `m_${k}_${left}`; if (ledDoc[id] || mark[id]) return;
        mgrs.forEach(em => out.push({ k: 'mgr_sched', u: '', em, mgr: 1, id: id + '_' + em, text: `موعد «${lbl}» لدفعة «${nm}» متروك للتحديد لاحقاً، وموعده المتوقع ${exp} (بعد ${left} يوماً). حدّده من صفحة مدير البرنامج: مواعيد رحلة المشارك.`, subj: `مطلوب تحديد موعد ${lbl}` }));
        mark[id] = Date.now();
      });
    }
    if (!out.length) return;
    report.push(`${C}: ${out.length} إشعارات`);
    if (dry) { out.forEach(x => Logger.log(`[تجربة] ${C} · ${x.k} · ${x.em || 'دون بريد'} · ${x.text}`)); return; }
    patch_(`obs/${C}/auto`, mark);                     // السجل أولاً حتى لا يتكرر الإرسال
    const now = Date.now();
    out.forEach(x => {
      if (!x.mgr) try { set_(`people/${x.u}/ntf/${x.id}`, { C, t: now, from: { r: 'إشعار آلي', n: '' }, text: x.text, auto: 1 }); notes++; } catch (e) { }
      if (x.em && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.em) && mails < MAX_MAIL_PER_RUN) {
        const subj = `${x.subj} · ${nm}`;
        const body = x.mgr ? `السلام عليكم،\n\n${x.text}\n\nصفحة الدفعة: ${base}#a-${C}\n\nالخادم اليومي للمنصة` : `السلام عليكم،\n\n${x.text}\n\nرحلتك على المنصة: ${base}#c-${C}\n\nفريق البرنامج`;
        try { send_(x.em, subj, body); mails++; } catch (e) { Logger.log('تعذّر البريد: ' + e); }
      }
    });
    try { add_(`obs/${C}/log`, { t: Date.now(), who: 'الخادم اليومي', what: `أُرسلت ${out.length} إشعارات آلية` }); } catch (e) { }
  });
  const sum = `فحص ${today}: ${cohorts.length} دفعات · ${notes} إشعارات · ${mails} رسائل بريد${dry ? ' (تجربة دون إرسال)' : ''}`;
  if (!dry) try { set_('sys/cron', { t: Date.now(), sum, rep: report.slice(0, 50) }); } catch (e) { }
  Logger.log(sum + '\n' + report.join('\n'));
  return sum;
}

/* ===== التواريخ ===== */
function ymd_(d) { return Utilities.formatDate(d, 'Asia/Riyadh', 'yyyy-MM-dd'); }
function daysBetween_(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5); }
function addMon_(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); }
function fuWin_(cfg) { const sc = cfg.sched || {}, f = cfg.fu || {}; if (!sc.d && !f.a) return null; const a = f.a || addMon_(sc.d, 4); return { a, b: f.b || (sc.d ? addMon_(sc.d, 5) : addMon_(a, 1)) }; }

/* ===== Firestore REST ===== */
function H_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }; }
function call_(method, url, payload) {
  const o = { method, headers: H_(), muteHttpExceptions: true, contentType: 'application/json' };
  if (payload) o.payload = JSON.stringify(payload);
  const r = UrlFetchApp.fetch(url, o), code = r.getResponseCode();
  if (code === 404) return null;
  if (code >= 300) throw new Error(code + ' ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText() || '{}');
}
function list_(col) { const out = []; let tok = '';
  do { const r = call_('get', `${DB}/${col}?pageSize=300${tok ? '&pageToken=' + encodeURIComponent(tok) : ''}`) || {};
    (r.documents || []).forEach(d => out.push({ id: d.name.split('/').pop(), name: d.name, data: fromF_({ mapValue: { fields: d.fields || {} } }) }));
    tok = r.nextPageToken || ''; } while (tok);
  return out; }
function queryGroup_(colId) {
  const r = call_('post', `${DB}:runQuery`, { structuredQuery: { from: [{ collectionId: colId, allDescendants: true }] } }) || [];
  return r.filter(x => x.document).map(x => ({ name: x.document.name, data: fromF_({ mapValue: { fields: x.document.fields || {} } }) })); }
function get_(path) { const d = call_('get', `${DB}/${path}`); return d ? fromF_({ mapValue: { fields: d.fields || {} } }) : null; }
function set_(path, obj) { return call_('patch', `${DB}/${path}`, { fields: toF_(obj).mapValue.fields }); }
function patch_(path, obj) { const mask = Object.keys(obj).map(k => 'updateMask.fieldPaths=' + encodeURIComponent('`' + k + '`')).join('&');
  return call_('patch', `${DB}/${path}?${mask}`, { fields: toF_(obj).mapValue.fields }); }
function add_(col, obj) { return call_('post', `${DB}/${col}`, { fields: toF_(obj).mapValue.fields }); }
function fromF_(v) { if (!v) return null;
  if ('stringValue' in v) return v.stringValue; if ('integerValue' in v) return +v.integerValue; if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue; if ('nullValue' in v) return null; if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromF_);
  if ('mapValue' in v) { const o = {}; Object.entries(v.mapValue.fields || {}).forEach(([k, x]) => o[k] = fromF_(x)); if (o.__arr && Object.keys(o).length === 1) return o.__arr; return o; }
  return null; }
function toF_(x) { if (x === null || x === undefined) return { nullValue: null }; if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'string') return { stringValue: x }; if (Array.isArray(x)) return { arrayValue: { values: x.map(toF_) } };
  const f = {}; Object.entries(x).forEach(([k, v]) => f[k] = toF_(v)); return { mapValue: { fields: f } }; }

/* ===== بطاقة البريد المصممة (نسخة مبسطة من بطاقة المنصة) ===== */
function mailHTML_(subject, body) {
  const E = t => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const link = t => E(t).replace(/(https:\/\/[^\s<]+)/g, u => `<a href="${u}" style="color:#06768A;word-break:break-all">${u}</a>`);
  const blocks = String(body).split(/\n\s*\n/).map(b => b.split('\n').filter(x => x.trim()));
  const sig = blocks.length > 1 ? blocks.pop() : [];
  const F = "font-family:Tahoma,'Segoe UI',Arial,sans-serif;";
  const inner = blocks.map((L, i) => i === 0 && /^السلام/.test(L[0]) ? `<p style="margin:0 0 14px;font-size:18px;font-weight:bold;color:#2A1A0C">${E(L[0])}</p>`
    : L.map(x => { const m = x.match(/^([^:]{2,40}):\s*(https:\/\/\S+)$/); return m ? `<p style="margin:10px 0"><a href="${E(m[2])}" style="display:inline-block;background:#06768A;color:#fff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:10px">${E(m[1])}</a></p>` : `<p style="margin:0 0 10px;font-size:15px;line-height:1.9;color:#2A1A0C">${link(x)}</p>`; }).join('')).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#F6EEDF;${F}" dir="rtl"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6EEDF"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff;border-radius:16px;overflow:hidden;${F}" dir="rtl">
<tr><td><img src="${APP.replace(/app\/$/, '')}mail/head.jpg" width="600" alt="قافلة الربع الخالي" style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td style="padding:22px 26px 6px;text-align:right"><span style="display:inline-block;background:#DCEEF0;color:#06768A;font-weight:bold;font-size:13px;padding:5px 12px;border-radius:20px">${E(String(subject).split(' · ')[0])}</span></td></tr>
<tr><td style="padding:10px 26px 8px;text-align:right">${inner}</td></tr>
${sig.length ? `<tr><td style="padding:4px 26px 18px;text-align:right;font-size:13px;color:#5E5A50">${sig.map(E).join('<br>')}</td></tr>` : ''}
<tr><td style="border-top:1px solid #E3DCCB"><img src="${APP.replace(/app\/$/, '')}mail/foot.jpg" width="600" alt="المركز البحثي التطبيقي وأكاديمية الفوزان" style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td style="background:#0A5867;color:#DCEEF0;font-size:11px;line-height:1.7;padding:10px 20px;text-align:center">قافلة تتبنّاها افتراضياً جهة راعية · جميع الحقوق محفوظة للمركز البحثي التطبيقي للقطاع غير الربحي والتنمية المجتمعية وأكاديمية الفوزان لتطوير قيادات التنمية المجتمعية</td></tr>
</table></td></tr></table></body></html>`;
}
