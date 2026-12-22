/**
 * خادم وسيط صغير لمنصة قافلة الربع الخالي (Google Apps Script، مجاني)
 * وظيفته: استدعاء Claude لميزات الذكاء الاصطناعي في المنصة دون كشف المفتاح في المتصفح.
 *
 * الإعداد (مرة واحدة):
 *  1) script.google.com ← مشروع جديد ← الصق هذا الملف.
 *  2) إعدادات المشروع ← خصائص النص البرمجي (Script properties):
 *       ANTHROPIC_API_KEY = مفتاحك من console.anthropic.com   (لا تضعه في أي مكان آخر)
 *       FIREBASE_API_KEY  = apiKey من firebase-config.js
 *       MODEL             = claude-sonnet-5-5   (اختياري)
 *  3) نشر ← نشر جديد ← نوع: تطبيق ويب ← التنفيذ باسم: أنا ← من يمكنه الوصول: أي شخص.
 *  4) انسخ رابط التطبيق (ينتهي بـ /exec) وضعه في CARAVAN.backend داخل public/firebase-config.js.
 */
const P = PropertiesService.getScriptProperties();
const LIMIT_PER_HOUR = 30;

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const user = verify_(req.idToken);
    if (!user) return out_({ error: { code: 'not_granted', message: 'دخول غير صالح' } });
    if (!rate_(user.localId)) return out_({ error: { code: 'rate_limited', message: 'تجاوزت الحد المسموح، حاول بعد قليل' } });
    if (req.kind === 'sample') return out_(sample_(req.input, req.opts || {}));
    return out_({ error: { code: 'invalid_argument', message: 'طلب غير معروف' } });
  } catch (err) {
    return out_({ error: { code: 'unavailable', message: String(err).slice(0, 200) } });
  }
}

function verify_(idToken) {
  if (!idToken) return null;
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + P.getProperty('FIREBASE_API_KEY'), {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true,
  });
  if (r.getResponseCode() !== 200) return null;
  const u = (JSON.parse(r.getContentText()).users || [])[0];
  return u && u.localId ? u : null;
}

function rate_(uid) {
  const c = CacheService.getScriptCache(), k = 'r_' + uid, n = +(c.get(k) || 0);
  if (n >= LIMIT_PER_HOUR) return false;
  c.put(k, String(n + 1), 3600);
  return true;
}

function sample_(input, opts) {
  const messages = typeof input === 'string' ? [{ role: 'user', content: input }] : (input || []).slice(-20);
  const tier = opts.modelTier;
  const model = P.getProperty('MODEL') || 'claude-sonnet-5-5';
  const r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': P.getProperty('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: model, max_tokens: tier === 'complex' ? 4000 : 2000, messages: messages }),
  });
  if (r.getResponseCode() !== 200) return { error: { code: r.getResponseCode() === 429 ? 'rate_limited' : 'unavailable', message: 'Claude ' + r.getResponseCode() } };
  const j = JSON.parse(r.getContentText());
  const text = (j.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
  return { text: text, truncated: j.stop_reason === 'max_tokens' };
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
