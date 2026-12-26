/* shim.js — يوفّر window.claude.use(name) فوق Firebase
   حتى تعمل شيفرة المنصة كما هي بعد نقلها من claude.ai.
   القدرات: user · db · downloads · mcp (Gmail من بريد المرسل نفسه، Jotform) · sample (عبر خادم Apps Script)
*/
(function () {
  'use strict';
  const CFG = window.FIREBASE_CONFIG;
  const APP = window.CARAVAN || {};               // إعدادات المنصة: owners, backend, jotformForm
  firebase.initializeApp(CFG);
  const auth = firebase.auth();
  const fs = firebase.firestore();
  try { fs.settings({ ignoreUndefinedProperties: true, experimentalAutoDetectLongPolling: true, merge: true }); } catch (e) {}
  const FV = firebase.firestore.FieldValue, FP = firebase.firestore.FieldPath;

  /* ---------- الدخول ---------- */
  // المشارك: دخول مجهول تلقائي (يُحفظ في المتصفح). الفريق: دخول بحساب Google.
  // على الجوال: الدخول بإعادة التوجيه (النوافذ المنبثقة غير موثوقة هناك)
  const MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  // عند طلب إذن Gmail لحساب داخل فعلاً: يُختار الحساب نفسه تلقائياً (login_hint) حتى لا يُختار حساب آخر بالخطأ
const gProvider = (scopes, hint) => { const p = new firebase.auth.GoogleAuthProvider(); (scopes || []).forEach(s => p.addScope(s)); p.setCustomParameters(hint ? { login_hint: hint } : { prompt: 'select_account' }); return p; };
  let GTOKEN = null, GTOKEN_EXP = 0;               // رمز Gmail المؤقت (ساعة)
  // يُحفظ رمز Google فقط إن طُلب معه إذن Gmail (رمز الدخول العادي لا يكفي للإرسال)
  const keepTok = r => { let want = false; try { want = sessionStorage.getItem('gwant') === '1'; sessionStorage.removeItem('gwant'); } catch (e) {} if (want && r && r.credential && r.credential.accessToken) { GTOKEN = r.credential.accessToken; GTOKEN_EXP = Date.now() + 50 * 60e3; try { sessionStorage.setItem('gtok', JSON.stringify([GTOKEN, GTOKEN_EXP])); } catch (e) {} } };
  try { const t = JSON.parse(sessionStorage.getItem('gtok') || 'null'); if (t && t[1] > Date.now()) { GTOKEN = t[0]; GTOKEN_EXP = t[1]; } } catch (e) {}
  const credOf = e => e && (e.credential || (firebase.auth.GoogleAuthProvider.credentialFromError && firebase.auth.GoogleAuthProvider.credentialFromError(e)));
  const ALREADY = e => e && (e.code === 'auth/credential-already-in-use' || e.code === 'auth/email-already-in-use') && credOf(e);
  const FALLBACK = e => e && /popup-blocked|internal-error|web-storage-unsupported|operation-not-supported|network-request-failed/.test(e.code || '');
  let LOGIN_ERR = null;
  // نتيجة العودة من صفحة Google (إن وُجدت) قبل أي دخول مجهول
  const redirectDone = auth.getRedirectResult().then(keepTok).catch(async e => {
    if (ALREADY(e)) { try { keepTok(await auth.signInWithCredential(credOf(e))); } catch (x) { LOGIN_ERR = x; } }
    else LOGIN_ERR = e;
  });
  const authReady = redirectDone.then(() => new Promise(res => {
    let done = false;
    auth.onAuthStateChanged(async u => {
      if (done) return;
      if (u) { done = true; return res(u); }
      try { await auth.signInAnonymously(); } catch (e) { done = true; res(null); }
    });
  }));
  async function viaRedirect(scopes) {
    try { if (scopes && scopes.length) sessionStorage.setItem('gwant', '1'); } catch (e) {}
    const u = auth.currentUser, p = gProvider(scopes, u && !u.isAnonymous && scopes && scopes.length ? u.email : '');
    // دخول الفريق يستبدل الهوية المجهولة مباشرة (لا ربط)، وإذن Gmail يُطلب للحساب نفسه
    if (u && !u.isAnonymous && scopes && scopes.length) await u.reauthenticateWithRedirect(p);
    else await auth.signInWithRedirect(p);
    return new Promise(() => {});                    // الصفحة تنتقل إلى Google
  }
  async function googleSignIn(scopes) {
    if (MOBILE) return viaRedirect(scopes);
    try { if (scopes && scopes.length) sessionStorage.setItem('gwant', '1'); } catch (e) {}
    const u = auth.currentUser, p = gProvider(scopes, u && !u.isAnonymous && scopes && scopes.length ? u.email : '');
    let r;
    try {
      if (u && !u.isAnonymous && scopes && scopes.length) r = await u.reauthenticateWithPopup(p);
      else r = await auth.signInWithPopup(p);
    } catch (e) {
      if (ALREADY(e)) r = await auth.signInWithCredential(credOf(e));   // الحساب مرتبط سابقاً: ادخل به مباشرة
      else if (FALLBACK(e)) return viaRedirect(scopes);
      else throw e;
    }
    keepTok(r);
    return r;
  }
  const errMsg = e => 'تعذّر الدخول بحساب Google. أعد المحاولة، وإن تكرر فأرسل هذه الرسالة لفريق الدعم: ' + ((e && (e.code || e.message)) || '');
  redirectDone.then(() => { if (LOGIN_ERR && !/redirect-cancelled|popup-closed/.test(LOGIN_ERR.code || '')) setTimeout(() => alert(errMsg(LOGIN_ERR)), 300); });
  window.caravanAuth = {
    async login() { try { await googleSignIn(); location.reload(); } catch (e) { if (e && e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') alert(errMsg(e)); } },
    async logout() { await auth.signOut(); try { sessionStorage.removeItem('gtok'); } catch (e) {} if (location.hash !== '#team') location.hash = ''; location.reload(); },
    user: () => auth.currentUser,
  };
  document.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('[data-a="gLogin"],[data-a="gLogout"]');
    if (!b) return; ev.preventDefault(); ev.stopPropagation();
    b.dataset.a === 'gLogin' ? window.caravanAuth.login() : window.caravanAuth.logout();
  }, true);

  const mail = u => (u && u.email && u.emailVerified ? u.email.toLowerCase() : '');
  let ROLE = null;
  async function role() {
    if (ROLE) return ROLE;
    const u = await authReady; const em = mail(u);
    let owner = false, team = false, sup = false, vis = false, visExp = false, visC = [];
    if (em) {
      // المشرف العام: ثابت في الإعدادات. مدير البرنامج: يضيفه المشرف العام في mgrs/{email}
      sup = owner = (APP.owners || []).map(s => s.toLowerCase()).includes(em);
      if (!owner) {   // القراءات الثلاث معاً لتقصير وقت الدخول
        const g = d => d.get().catch(() => null);
        const [m, o, st, vs] = await Promise.all([g(fs.doc('mgrs/' + em)), g(fs.doc('obs/_mgr')), g(fs.doc('staff/' + em)), g(fs.doc('vis/' + em))]);
        owner = !!(m && m.exists) || !!(o && o.exists && ((o.data() || {}).emails || []).map(x => String(x).toLowerCase().trim()).includes(em));
        team = !!(st && st.exists);
        const vd = vs && vs.exists ? (vs.data() || {}) : null;
        visExp = !!(vd && vd.exp && vd.exp < Date.now());
        vis = !owner && !team && !!vd && !visExp;
        visC = vd ? (vd.cohorts || []) : [];
      }
    }
    ROLE = { owner, sup, team: owner || team, vis, visExp: visExp && !owner && !team, visC: vis ? visC : [], email: em };
    return ROLE;
  }

  const user = {
    id: async () => { const u = await authReady; return u ? u.uid : ''; },
    canEdit: async () => (await role()).team,
    isOwner: async () => (await role()).owner,
    can: async n => (n === 'data.write' ? true : null),
    me: async () => { const u = await authReady; const r = await role(); return { id: u ? u.uid : '', name: (u && u.displayName) || '', email: r.email, isOwner: r.owner, isSuper: r.sup, isVisitor: !!r.vis, visitorExpired: !!r.visExp, visCohorts: r.visC || [], anonymous: !!(u && u.isAnonymous) }; },
    profiles: async ids => Object.fromEntries((ids || []).map(i => [i, { id: i, name: '' }])),
    search: async () => [],
  };

  /* ---------- قاعدة البيانات ---------- */
  // Firestore لا يقبل مصفوفة داخل مصفوفة: تُغلَّف وتُفكّ تلقائياً
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
  function enc(v, inArr) {
    if (Array.isArray(v)) { const a = v.map(x => enc(x, true)); return inArr ? { __arr: a } : a; }
    if (isObj(v)) { const o = {}; for (const k in v) if (v[k] !== undefined) o[k] = enc(v[k], false); return o; }
    return v;
  }
  function dec(v) {
    if (Array.isArray(v)) return v.map(dec);
    if (v && typeof v === 'object') {
      if (typeof v.toMillis === 'function') return v.toMillis();
      const ks = Object.keys(v); if (ks.length === 1 && ks[0] === '__arr' && Array.isArray(v.__arr)) return v.__arr.map(dec);
      const o = {}; for (const k of ks) o[k] = dec(v[k]); return o;
    }
    return v;
  }
  const ERR = e => {
    const c = e && e.code;
    const m = { 'permission-denied': 'not_granted', 'unauthenticated': 'not_granted', 'not-found': 'invalid_argument', 'invalid-argument': 'invalid_argument', 'resource-exhausted': 'quota_exceeded', 'unavailable': 'unavailable', 'failed-precondition': 'invalid_argument' };
    return { code: m[c] || 'unavailable', message: (e && e.message) || String(e), fb: c };
  };
  const wrapP = p => p.catch(e => { throw ERR(e); });
  const meta = s => ({ fromCache: !!(s.metadata && s.metadata.fromCache), hasPendingWrites: !!(s.metadata && s.metadata.hasPendingWrites) });
  const dsnap = s => { const d = s.exists ? dec(s.data()) : undefined; return { id: s.id, exists: !!s.exists, data: () => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))), metadata: meta(s) }; };
  const qsnap = s => { const docs = s.docs.map(dsnap); return { docs, size: docs.length, empty: !docs.length, metadata: meta(s), docChanges: () => s.docChanges().map(c => ({ type: c.type, doc: dsnap(c.doc), oldIndex: c.oldIndex, newIndex: c.newIndex })) }; };
  // تحديث بدمج متداخل (كما في claude.ai): الكائنات تُدمج حقلاً حقلاً، والمصفوفات تُستبدل
  function flat(o, pre, out) {
    for (const k in o) {
      const v = o[k]; if (v === undefined) continue;
      const p = pre.concat(String(k));
      if (isObj(v)) { if (Object.keys(v).length) flat(v, p, out); }
      else out.push([p, enc(v, false)]);
    }
    return out;
  }
  const lockId = p => p.replace(/\//g, '|');
  function docRef(path) {
    const r = fs.doc(path);
    return {
      id: r.id, path,
      get: () => wrapP(r.get().then(dsnap)),
      // set(d, {merge:true}) يدمج مع الوثيقة القائمة كما في Firestore؛ وبدونها يستبدل الوثيقة كاملة
      set: (d, o) => wrapP(o && o.merge ? r.set(enc(d || {}, false), { merge: true }) : r.set(enc(d || {}, false))),
      update: d => {
        const pairs = flat(d || {}, [], []);
        if (!pairs.length) return wrapP(r.get().then(s => { if (!s.exists) throw { code: 'not-found' }; }));
        const args = []; pairs.forEach(([p, v]) => { args.push(new FP(...p), v); });
        return wrapP(r.update(...args));
      },
      delete: () => wrapP(r.delete()),
      acquire: ({ holder, ttlMs, data } = {}) => wrapP(fs.runTransaction(async tx => {
        const L = fs.collection('locks').doc(lockId(path)); const s = await tx.get(L); const now = Date.now();
        const x = s.exists ? s.data() : null;
        if (x && x.holder !== holder && (x.exp || 0) > now) return { acquired: false, holder: x.holder, version: x.v || 0, expiresAt: new Date(x.exp).toISOString() };
        const v = ((x && x.v) || 0) + 1, exp = now + (ttlMs || 30000);
        tx.set(L, { holder, exp, v, path, data: enc(data || null, false) });
        return { acquired: true, version: v, holder, expiresAt: new Date(exp).toISOString() };
      })),
      onSnapshot: (next, err) => r.onSnapshot(s => next(dsnap(s)), e => err && err(ERR(e))),
      collection: p => colRef(path + '/' + p),
    };
  }
  function query(q, path) {
    return {
      where: (f, op, v) => query(q.where(f, op, v), path),
      orderBy: (f, dir) => query(q.orderBy(f, dir || 'asc'), path),
      limit: n => query(q.limit(n), path),
      get: () => wrapP(q.get().then(qsnap)),
      onSnapshot: (next, err) => q.onSnapshot(s => next(qsnap(s)), e => err && err(ERR(e))),
    };
  }
  function colRef(path) {
    const c = fs.collection(path);
    return Object.assign(query(c, path), {
      path,
      doc: id => docRef(path + '/' + (id || c.doc().id)),
      add: async d => { const ref = docRef(path + '/' + c.doc().id); await ref.set(d); return ref; },
    });
  }
  const db = { doc: docRef, collection: colRef };

  /* ---------- التنزيل ---------- */
  const downloads = {
    save: async ({ filename, data }) => {
      const b = data instanceof Blob ? data : new Blob([data], { type: /\.csv$/i.test(filename) ? 'text/csv;charset=utf-8' : /\.html?$/i.test(filename) ? 'text/html;charset=utf-8' : /\.json$/i.test(filename) ? 'application/json' : 'application/octet-stream' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      return { status: 'saved' };
    },
  };

  /* ---------- الموصلات ---------- */
  const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const b64 = s => btoa(unescape(encodeURIComponent(s)));
  const hdr = s => (/^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=');
  // إذن واحد يكفي للإرسال من Gmail ولإضافة موعد الورشة إلى تقويم Google
  const GSCOPES = ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/calendar.events'];
  const dropTok = () => { GTOKEN = null; GTOKEN_EXP = 0; try { sessionStorage.removeItem('gtok'); } catch (e) {} };
  async function gmailToken() {
    if (GTOKEN && Date.now() < GTOKEN_EXP) return GTOKEN;
    const u = auth.currentUser;
    if (!u || u.isAnonymous) throw { code: 'not_granted', message: 'سجّل الدخول بحساب Google أولاً' };
    try { await googleSignIn(GSCOPES); }
    catch (e) {
      if (e && e.code === 'auth/user-mismatch') throw { code: 'not_granted', message: 'اخترتَ في نافذة Google حساباً غير الحساب الذي دخلت به المنصة. أعد الإرسال واختر الحساب نفسه: ' + (u.email || '') };
      throw { code: 'not_granted', message: (e && e.message) || 'لم يُمنح إذن الإرسال' }; }
    if (!GTOKEN) throw { code: 'needs_reauth', message: 'لم يصل إذن Gmail' };
    return GTOKEN;
  }
  // على الجوال: إذن Gmail يتطلب الانتقال إلى Google، فتُحفظ الرسائل وتُرسل تلقائياً بعد العودة
  const QK = 'gqueue';
  let qTimer = null;
  function queueMail(m) {
    let q = []; try { q = JSON.parse(sessionStorage.getItem(QK) || '[]'); } catch (e) {}
    q.push(m); sessionStorage.setItem(QK, JSON.stringify(q)); sessionStorage.setItem('ghash', location.hash);
    clearTimeout(qTimer); qTimer = setTimeout(() => { gmailToken().catch(e => { sessionStorage.removeItem(QK); alert('لم يُمنح إذن الإرسال من Gmail: ' + ((e && e.message) || '')); }); }, 600);
  }
  async function flushQueue() {
    let q = []; try { q = JSON.parse(sessionStorage.getItem(QK) || '[]'); } catch (e) {}
    if (!q.length) return;
    const h = sessionStorage.getItem('ghash'); sessionStorage.removeItem(QK); sessionStorage.removeItem('ghash');
    if (h && location.hash !== h) location.hash = h;
    if (!(GTOKEN && Date.now() < GTOKEN_EXP)) { alert('لم تُرسل الرسائل لأن إذن الإرسال من Gmail لم يُمنح. أعد المحاولة ووافق على الإذن.'); return; }
    let ok = 0; const bad = [];
    for (const m of q) { try { await gmailSendNow(m); ok++; } catch (e) { bad.push(m.to + ' (' + ((e && e.message) || '') + ')'); } }
    try { window.caravanOnSent && window.caravanOnSent({ ok, bad: bad.length }); } catch (e) {}
    setTimeout(() => alert(ok ? `أُرسلت ${ok} رسالة من بريدك${bad.length ? `\nتعذّر إرسال: ${bad.join('، ')}` : ''}` : `تعذّر الإرسال: ${bad.join('، ')}`), 300);
  }
  authReady.then(() => setTimeout(flushQueue, 800));
  async function gmailSend(m) {
    // إرسال في الخلفية (التذكيرات الآلية): لا يطلب إذناً ولا ينقل الصفحة، ويُرسل فقط إن كان الإذن قائماً
    if (m && m.bg && !(GTOKEN && Date.now() < GTOKEN_EXP)) throw { code: 'needs_reauth', message: 'لا إذن قائم للإرسال في الخلفية' };
    if (MOBILE && !(GTOKEN && Date.now() < GTOKEN_EXP)) { queueMail(m); return { payload: { queued: true } }; }
    return gmailSendNow(m);
  }
  // مرفقات من ملفات المنصة نفسها فقط (مسار نسبي يبدأ بـ /guides/)
  const ATT = new Map();
  async function attData(u) {
    if (!/^\/guides\/[a-z0-9-]+\.pdf$/.test(u)) throw { code: 'tool_error', message: 'مرفق غير مسموح' };
    if (ATT.has(u)) return ATT.get(u);
    const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw { code: 'tool_error', message: 'تعذّر تحميل المرفق' };
    const a = new Uint8Array(await r.arrayBuffer()); let bin = ''; for (let i = 0; i < a.length; i += 32768) bin += String.fromCharCode.apply(null, a.subarray(i, i + 32768));
    const d = btoa(bin); ATT.set(u, d); return d;
  }
  async function gmailSendNow({ to, cc, bcc, subject, body, attachments, html }) {
    const tok = await gmailToken();
    const list = v => (Array.isArray(v) ? v : v ? [v] : []).join(', ');
    const lines = ['To: ' + list(to)]; if (cc && list(cc)) lines.push('Cc: ' + list(cc)); if (bcc && list(bcc)) lines.push('Bcc: ' + list(bcc));
    const att = Array.isArray(attachments) ? attachments.filter(x => x && x.url) : [];
    let r;
    const enc = t => b64(t || '').replace(/.{76}/g, '$&\r\n');
    const textPart = (B2) => html ? ['Content-Type: multipart/alternative; boundary="' + B2 + '"', '', '--' + B2, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', enc(body), '--' + B2, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', enc(html), '--' + B2 + '--', ''] : ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', enc(body)];
    const ALT = 'caravan_alt_' + Math.random().toString(36).slice(2);
    if (att.length) {
      const B = 'caravan_' + Math.random().toString(36).slice(2);
      lines.push('Subject: ' + hdr(subject || ''), 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="' + B + '"', '', '--' + B, ...textPart(ALT));
      for (const x of att) { const d = await attData(x.url); const fn = String(x.name || 'file.pdf');
        lines.push('--' + B, 'Content-Type: application/pdf; name="' + hdr(fn) + '"', "Content-Disposition: attachment; filename=\"" + hdr(fn) + "\"; filename*=UTF-8''" + encodeURIComponent(fn), 'Content-Transfer-Encoding: base64', '', d.replace(/.{76}/g, '$&\r\n')); }
      lines.push('--' + B + '--', '');
      r = await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'message/rfc822' }, body: lines.join('\r\n') });
    } else {
      lines.push('Subject: ' + hdr(subject || ''), 'MIME-Version: 1.0', ...textPart(ALT));
      r = await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'message/rfc822' }, body: lines.join('\r\n') });
    }
    if (r.status === 401 || r.status === 403) { const t = await r.text(); GTOKEN = null; try { sessionStorage.removeItem('gtok'); } catch (e) {}
      if (/accessNotConfigured|has not been used|is disabled/i.test(t)) throw { code: 'tool_error', message: 'Gmail API غير مفعّلة في مشروع Google Cloud' };
      throw { code: 'needs_reauth', message: 'يلزم إذن الإرسال من Gmail: اضغط «أرسل» مجدداً' }; }
    if (!r.ok) throw { code: 'tool_error', message: 'Gmail ' + r.status + ' ' + (await r.text()).slice(0, 200) };
    return { payload: await r.json() };
  }
  // Jotform: مفتاح الواجهة محفوظ في sys/secrets (يقرؤه المالك فقط)
  let JF = null; const JFS = new Map();
  async function jfKey() {
    if (JF) return JF;
    try { const s = await fs.doc('sys/secrets').get(); JF = s.exists && (s.data() || {}).jotformKey; } catch (e) {}
    if (!JF) throw { code: 'server_not_connected', message: 'أضف مفتاح Jotform في إعدادات المنصة' };
    return JF;
  }
  // طلب بسيط دون ترويسات خاصة (يتجنب قيود المتصفح عبر النطاقات)
  async function jfGet(url) {
    let r; try { r = await fetch(url); } catch (e) { throw { code: 'tool_error', message: 'تعذّر الاتصال بـ Jotform' }; }
    if (r.status === 401 || r.status === 403) { JF = null; throw { code: 'server_not_connected', message: 'مفتاح Jotform غير صالح أو بلا صلاحية' }; }
    if (!r.ok) throw { code: 'tool_error', message: 'Jotform ' + r.status };
    let j; try { j = await r.json(); } catch (e) { throw { code: 'tool_error', message: 'رد غير مفهوم من Jotform' }; }
    if (j && j.responseCode && j.responseCode !== 200) throw { code: 'tool_error', message: 'Jotform: ' + (j.message || j.responseCode) };
    return { json: async () => j };
  }
  async function jotform(tool, input) {
    const k = await jfKey(); const base = 'https://api.jotform.com';
    if (tool === 'list_submissions') {
      const ids = [];
      for (const f of input.form_ids || []) {
        const r = await jfGet(`${base}/form/${encodeURIComponent(f)}/submissions?limit=${input.limit || 1000}&orderby=created_at&apiKey=${encodeURIComponent(k)}`);
        const j = await r.json(); (j.content || []).forEach(s => { if (s.status !== 'DELETED') { JFS.set(String(s.id), s); ids.push(String(s.id)); } });
      }
      return { payload: { data: { submission_ids: ids } } };
    }
    if (tool === 'fetch') {
      const id = String(input.id || '').replace(/\D/g, '');
      let s = JFS.get(id);
      if (!s) { const r = await jfGet(`${base}/submission/${id}?apiKey=${encodeURIComponent(k)}`); s = (await r.json()).content; }
      return { payload: { data: { id, metadata: { answers: s.answers, created_at: s.created_at } } } };
    }
    throw { code: 'tool_error', message: 'أداة غير مدعومة: ' + tool };
  }
  // تقويم Google: حدث واحد لكل دفعة، يُدعى إليه المشاركون المقبولون والفريق والإدارة (لا يرى المدعوون بعضهم)
  async function calFetch(url, opt, again) {
    const tok = await gmailToken();
    const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } });
    if (r.status === 401 || (r.status === 403 && !again && /insufficient|scope/i.test(await r.clone().text()))) {
      dropTok(); if (again || (opt && opt.silent)) throw { code: 'needs_reauth', message: 'يلزم إذن التقويم' };
      return calFetch(url, opt, true);
    }
    if (r.status === 403) { const t = await r.text(); if (/accessNotConfigured|has not been used|disabled/i.test(t)) throw { code: 'tool_error', message: 'واجهة Google Calendar غير مفعّلة في مشروع Firebase. فعّلها من Google Cloud ثم أعد المحاولة.' }; throw { code: 'tool_error', message: 'Calendar 403 ' + t.slice(0, 200) }; }
    return r;
  }
  async function calendar(tool, input) {
    if (tool !== 'upsert_event') throw { code: 'tool_error', message: 'أداة غير مدعومة: ' + tool };
    if (input.silent && !(GTOKEN && Date.now() < GTOKEN_EXP)) throw { code: 'needs_reauth', message: 'لا إذن تقويم بعد' };
    const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    const want = [...new Set((input.attendees || []).map(e => String(e).trim().toLowerCase()).filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
    const body = { summary: input.summary, description: input.description || '', location: input.location || '',
      start: { dateTime: input.start, timeZone: input.timeZone || 'Asia/Riyadh' }, end: { dateTime: input.end, timeZone: input.timeZone || 'Asia/Riyadh' },
      guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false, reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 60 }] } };
    let ev = null;
    if (input.id) { const g = await calFetch(base + '/' + encodeURIComponent(input.id), { method: 'GET', silent: input.silent }); if (g.ok) { ev = await g.json(); if (ev.status === 'cancelled') ev = null; } }
    let r;
    if (ev) {
      const had = new Map((ev.attendees || []).map(a => [String(a.email).toLowerCase(), a]));
      body.attendees = want.map(e => had.get(e) || { email: e });
      r = await calFetch(base + '/' + encodeURIComponent(ev.id) + '?sendUpdates=all', { method: 'PATCH', body: JSON.stringify(body), silent: input.silent });
    } else {
      body.attendees = want.map(e => ({ email: e }));
      r = await calFetch(base + '?sendUpdates=all', { method: 'POST', body: JSON.stringify(body), silent: input.silent });
    }
    if (!r.ok) throw { code: 'tool_error', message: 'Calendar ' + r.status + ' ' + (await r.text()).slice(0, 200) };
    const j = await r.json();
    return { payload: { id: j.id, htmlLink: j.htmlLink, attendees: (j.attendees || []).length } };
  }
  const mcp = {
    callTool: async (server, tool, input) => {
      if (server === 'Calendar') return calendar(tool, input || {});
      if (server === 'Gmail' && tool === 'send_message') return gmailSend(input || {});
      if (server === 'Jotform') return jotform(tool, input || {});
      throw { code: 'server_not_connected', message: server };
    },
    listTools: async () => [],
  };

  /* ---------- Claude عبر الخادم الوسيط ---------- */
  async function backend(body) {
    const u = await authReady; if (!u) throw { code: 'not_granted' };
    const t = await u.getIdToken();
    const r = await fetch(APP.backend, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, idToken: t }) });
    const j = await r.json().catch(() => ({ error: { code: 'unavailable' } }));
    if (j.error) throw j.error;
    return j;
  }
  let sample = null;
  if (APP.backend) {
    sample = async (input, opts) => { const j = await backend({ kind: 'sample', input, opts: { modelTier: opts && opts.modelTier } }); return { text: j.text || '', truncated: !!j.truncated }; };
    sample.json = async (input, opts) => {
      const r = await sample(typeof input === 'string' ? input + '\n\nأعد JSON صالحاً فقط دون أي نص آخر.' : input, opts);
      const t = r.text.replace(/^[\s\S]*?(\{|\[)/, '$1').replace(/(\}|\])[^}\]]*$/, '$1');
      try { return JSON.parse(t); } catch (e) { throw { code: 'transform_error', message: 'رد غير صالح', text: r.text }; }
    };
    sample.limits = async () => ({ images: false, webSearch: false });
  }

  /* ---------- أدوات المالك ---------- */
  // حفظ مفتاح Jotform (يقرؤه المالك فقط)
  document.addEventListener('click', async ev => {
    const b = ev.target.closest && ev.target.closest('[data-a="jfKeySave"]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const i = document.getElementById('jfKeyIn'); const k = ((i && i.value) || '').trim();
    if (!/^[A-Za-z0-9]{20,64}$/.test(k)) { alert('المفتاح غير صحيح: انسخه كاملاً من صفحة API في Jotform.'); return; }
    b.disabled = true; const t0 = b.textContent; b.textContent = 'جارٍ التحقق…';
    try { const r = await fetch('https://api.jotform.com/user?apiKey=' + encodeURIComponent(k)); const j = await r.json().catch(() => ({}));
      if (!r.ok || j.responseCode !== 200) { alert('رفض Jotform هذا المفتاح (' + (j.message || r.status) + '). تأكد أنك نسخته كاملاً وأنه مفعّل.'); b.disabled = false; b.textContent = t0; return; } }
    catch (e) { alert('تعذّر الاتصال بـ Jotform من المتصفح. أعد المحاولة بعد قليل.'); b.disabled = false; b.textContent = t0; return; }
    b.disabled = false; b.textContent = t0;
    try { await fs.doc('sys/secrets').set({ jotformKey: k, t: Date.now(), by: mail(auth.currentUser) }, { merge: true }); try { await fs.collection('audit').add({ t: Date.now(), by: mail(auth.currentUser), what: 'غيّر مفتاح Jotform' }); } catch (x) {} JF = k; i.value = ''; const r = document.querySelector('[data-a="intLoad"]'); r && r.click(); window.caravanAfterKey && window.caravanAfterKey(); }
    catch (e) { alert('تعذّر الحفظ: ' + (e.code || e.message)); }
  }, true);
  // قائمة فريق العمل staff/{email}: تُبنى من فرق كل الدفعات، وتمنح صلاحية لوحات الفريق
  window.caravanSyncStaff = async function () {
    const r = await role(); if (!r.owner) return;
    const want = new Map();
    const add = (e, C) => { e = String(e || '').trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return; if (!want.has(e)) want.set(e, new Set()); want.get(e).add(C); };
    const cs = await fs.collection('cfg').get();
    await Promise.all(cs.docs.map(async d => {
      const t = await fs.doc(`obs/${d.id}/cfg/team`).get(); if (!t.exists) return; const T = t.data();
      T.coord && add(T.coord.email, d.id); T.fac && add(T.fac.email, d.id); (T.list || []).forEach(o => o && add(o.email, d.id)); (T.facx || []).forEach(o => o && add(o.email, d.id)); (T.coordx || []).forEach(o => o && add(o.email, d.id));
    }));
    const have = await fs.collection('staff').get(); const b = fs.batch();
    have.docs.forEach(d => { if (!want.has(d.id)) b.delete(d.ref); });
    want.forEach((C, e) => b.set(fs.doc('staff/' + e), { cohorts: [...C], t: Date.now() }));
    await b.commit();
  };

  const CAPS = { user, db, downloads, mcp, sample };
  window.claude = {
    use: async n => { await authReady; if (!auth.currentUser) return null; return CAPS[n] || null; },
  };
  window.__fb = { auth, fs };
})();
