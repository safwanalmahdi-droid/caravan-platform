"""يحوّل نسخة claude.ai من المنصة إلى نسخة Firebase (يُشغَّل مرة واحدة عند النقل)."""
import sys,re
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
def R(a,b,n=1):
    global s
    c=s.count(a)
    assert c==n,(c,n,a[:90])
    s=s.replace(a,b)
NOTE="\\nملاحظة: قد يفتح الرابط أولاً صفحة «إشعار إعادة توجيه» من Google، فاضغط الرابط الظاهر فيها لتصل إلى المنصة."
# الروابط
R("const platLink=l=>{l=String(l||'').trim().split('#')[0];return /^https:\\/\\/claude\\.ai\\/artifact\\/[A-Za-z0-9_-]+\\/?$/.test(l)?l.replace(/\\/$/,''):'https://claude.ai/artifact/6xaWaQh5UvmRsLfqqeTDDX'};",
  "const platLink=l=>{l=String(l||'').trim().split('#')[0];return /^https:\\/\\/[a-z0-9-]+\\.(web\\.app|firebaseapp\\.com)\\/?$/.test(l)?l.replace(/\\/?$/,'/'):PLAT_URL};")
R("PLAT_URL='https://claude.ai/artifact/6xaWaQh5UvmRsLfqqeTDDX';","PLAT_URL=(window.CARAVAN&&window.CARAVAN.url)||(location.origin+'/');")
# لم يعد البريد يمر عبر موصل يغلّف الروابط
R("body:/https:\\/\\//.test(m.body)&&!m.body.includes('إشعار إعادة توجيه')?m.body+'\\n"+NOTE+"':m.body}","body:m.body}")
R(NOTE+"':","':")
# نصوص claude.ai
R("<p>تُقرأ الطلبات من حساب Jotform المربوط بحسابك في claude.ai. اربط Jotform من إعدادات الروابط (Connectors) في claude.ai، واسمح للمنصة باستخدامه عند السؤال، ثم أعد التحميل.</p><button class=\"btn teal\" data-a=\"intLoad\">إعادة المحاولة</button>",
  "<p>تُقرأ الطلبات من Jotform بمفتاح الواجهة (API Key) الخاص بحسابك. أنشئه من Jotform: Settings ← API ← Create New Key (صلاحية Read Access)، ثم الصقه هنا. يُحفظ المفتاح في المنصة ولا يراه غير مدير البرنامج.</p><div class=\"row\"><input id=\"jfKeyIn\" dir=\"ltr\" autocomplete=\"off\" placeholder=\"Jotform API Key\" style=\"flex:1;min-width:200px\"><button class=\"btn pri\" data-a=\"jfKeySave\">احفظ المفتاح</button><button class=\"btn teal\" data-a=\"intLoad\">إعادة المحاولة</button></div>")
R("<p>المنصة تحتاج تسجيل الدخول في claude.ai وصلاحية «مساهم» على الأقل. يمكنك تجربة المحاكاة على جهاز واحد.</p>","<p>تعذّر الاتصال بقاعدة بيانات المنصة. تحقق من الإنترنت ثم أعد تحميل الصفحة، أو جرّب المحاكاة على جهاز واحد.</p>")
R("(db?'':'المنصة تحتاج تسجيل الدخول في claude.ai.')","(db?'':'تعذّر الاتصال بالمنصة، أعد تحميل الصفحة.')")
R("تعذّر التعرف على حسابك. تأكد من تسجيل الدخول في claude.ai وأن لديك صلاحية «مساهم» على المنصة.","تعذّر التعرف على جهازك. أعد تحميل الصفحة، وتأكد من أن المتصفح لا يمنع حفظ بيانات المواقع.")
R("وادخل إلى حسابك في claude.ai قبل الحضور.","وافتح المنصة من الجهاز والمتصفح نفسيهما اللذين سجّلت منهما.")
R("وجهّز جهازك وحسابك في claude.ai مسبقاً،","وجهّز جهازك وافتح المنصة من المتصفح نفسه الذي سجّلت منه،")
R("lines.push('تنبيه: الرابط لا يفتح إلا بعد أن يشارككم مدير البرنامج المنصة بصلاحية «محرر» على claude.ai.')","lines.push('ادخل بحساب Google المرتبط بهذا البريد نفسه من زر «دخول فريق العمل» في الصفحة الرئيسية للمنصة.')")
# دخول الفريق والخروج
R("<p class=\"small mute\">${connected?(db?","<p class=\"small\" style=\"margin-top:10px\">${MYEMAIL?`داخل بحساب <span dir=\"ltr\">${esc(MYEMAIL)}</span> (ليس ضمن فريق العمل) · <button class=\"btn sm\" data-a=\"gLogout\">تسجيل الخروج</button>`:`<button class=\"btn sm\" data-a=\"gLogin\">دخول فريق العمل بحساب Google</button>`}</p>\n   <p class=\"small mute\">${connected?(db?")
R("<p>قافلة الربع الخالي · نشاط المحاكاة الافتراضي للقيادات · المركز","${admin&&MYEMAIL?`<p class=\"small\" style=\"margin-bottom:4px\"><span dir=\"ltr\">${esc(MYEMAIL)}</span> · <button class=\"btn sm\" data-a=\"gLogout\">تسجيل الخروج</button></p>`:''}<p>قافلة الربع الخالي · نشاط المحاكاة الافتراضي للقيادات · المركز")
# إلغاء الحدث الاختياري: set بدل update ليُحذف المفتاح فعلاً
R("delete evt[sl];await ref.update({evt})}","delete evt[sl];await ref.set({...g,evt})}")
# مزامنة قائمة فريق العمل بعد حفظ الفريق
R("toast('حُفظ فريق الدفعة');render()}","toast('حُفظ فريق الدفعة');window.caravanSyncStaff&&window.caravanSyncStaff().catch(()=>{});render()}")

R("الإرسال من Gmail غير متاح في هذا العرض. افتح المنصة في claude.ai مع ربط Gmail، أو انسخ النصوص من المعاينة.","الإرسال يحتاج الدخول بحساب Google. يمكنك نسخ النصوص من المعاينة.")
R("toast(e.code==='needs_reauth'?'أعد ربط Gmail من إعدادات claude.ai ثم حاول مجدداً':e.code==='server_not_connected'?'Gmail غير مربوط بحسابك في claude.ai':'لم يُسمح بالإرسال من Gmail لهذه الصفحة')","toast(e.code==='needs_reauth'?'انتهى إذن Gmail، اضغط «أرسل» مجدداً للسماح':'لم يُمنح إذن الإرسال من Gmail')")
R("e.code==='server_not_connected'||e.code==='needs_reauth'||e.code==='not_in_manifest'||e.code==='blocked_by_policy')){toast(e.code==='needs_reauth'","e.code==='server_not_connected'||e.code==='needs_reauth'||e.code==='not_granted'||e.code==='not_in_manifest'||e.code==='blocked_by_policy')){toast(e.code==='needs_reauth'")
R("if(raw&&!/^https:\\/\\/claude\\.ai\\/artifact\\/[A-Za-z0-9_-]+$/.test(l)){toast('الصق رابط المنصة بصيغة https://claude.ai/artifact/… وليس رابط محادثة');return}","if(raw&&!/^https:\\/\\/[a-z0-9-]+\\.(web\\.app|firebaseapp\\.com)$/.test(l)){toast('الصق رابط المنصة بصيغة https://caravan-rub.web.app');return}")

# رابط المنصة صار ثابتاً على Firebase: لا يلزم حفظه لكل دفعة
R("ok:!!n&&!!CFG.link&&!noRoom.length","ok:!!n&&!noRoom.length")
R("CFG.link?'الرابط محفوظ':'رابط المنصة غير محفوظ'","'رابط المنصة جاهز'")
R('<h3>رابط المنصة</h3><p class="small mute" style="margin:0 0 6px">الصق رابط المنصة، ويُضاف إليه رمز الدفعة <b dir="ltr">#c-${C}</b> في الدعوات تلقائياً.</p><form class="row" id="linkF"><input id="lnk" data-keep="1" dir="ltr" placeholder="https://claude.ai/..." value="${esc(link)}" style="flex:1"><button class="btn sm">حفظ الرابط</button></form>',
  '<h3>رابط المنصة</h3><p class="small mute" style="margin:0 0 6px">رابط الدفعة في الدعوات: <b dir="ltr">${esc(platLink(link))}#c-${C}</b></p>')
head='''<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex">
<script src="/vendor/firebase-app-compat.js"></script>
<script src="/vendor/firebase-auth-compat.js"></script>
<script src="/vendor/firebase-firestore-compat.js"></script>
<script src="/firebase-config.js"></script>
<script src="/shim.js"></script>
<style>html{color-scheme:light}body{margin:0;font:14px/1.5 system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>
</head><body>
'''
open(dst,'w',encoding='utf-8').write(head+s+'\n</body></html>\n')
print('ok',len(s))
