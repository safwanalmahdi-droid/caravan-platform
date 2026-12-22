# دليل التشغيل والإعداد

## مرة واحدة عند البداية

### 1. مفتاح النشر من GitHub إلى Firebase
1. Firebase Console ← ⚙️ Project settings ← Service accounts ← **Generate new private key** (ينزل ملف JSON).
2. Google Cloud Console ← IAM ← الحساب `firebase-adminsdk-…@caravan-rub.iam.gserviceaccount.com` ← ✏️ ← أضف الدورين: **Firebase Admin** و **Service Account User**.
3. GitHub ← المستودع ← Settings ← Secrets and variables ← Actions ← **New repository secret**
   - الاسم: `FIREBASE_SERVICE_ACCOUNT`
   - القيمة: محتوى ملف JSON كاملاً.
4. احذف الملف من جهازك بعد الحفظ. لا تشاركه في أي محادثة أو بريد.

### 2. الدخول بحساب Google
- Firebase Console ← Authentication ← Sign-in method: **Google** و **Anonymous** مفعّلان.
- Authentication ← Settings ← Authorized domains: تأكد من وجود `caravan-rub.web.app` و `caravan-rub.firebaseapp.com`.

### 3. الإرسال من Gmail (لدعوات الفريق والمشاركين)
- Google Cloud Console ← APIs & Services ← Library ← **Gmail API** ← Enable.
- عند أول إرسال يظهر لكل مرسل طلب إذن «إرسال البريد نيابة عنك». قد تظهر عبارة «لم تتحقق Google من التطبيق»: اختر «متقدم» ثم «الانتقال إلى caravan-rub». يكفي هذا لعدد صغير من أعضاء الفريق (حتى 100 مستخدم).

### 4. طلبات الاهتمام (Jotform)
- من المنصة: لوحة المدير ← طلبات الاهتمام ← الصق مفتاح Jotform API (Read Access) ← احفظ.

### 5. ميزات Claude (اختياري)
- اتبع التعليمات في أعلى `backend/Code.gs`، ثم ضع رابط /exec في `CARAVAN.backend` داخل `public/firebase-config.js`.

## إضافة مدير برنامج آخر
- الأسهل: من المنصة (قائمة المدراء في obs/_mgr).
- أو ثابتاً: أضف البريد في `OWNERS()` داخل `firestore.rules` وفي `CARAVAN.owners`.

## إضافة عضو فريق
- أدخل بريده (حساب Google) في «فريق الدفعة» داخل إعدادات الدفعة ثم احفظ. تُحدَّث صلاحياته تلقائياً.
- يدخل العضو من زر «دخول فريق العمل بحساب Google» في الصفحة الرئيسية للمنصة.

## المشاركون
- يدخلون برمز الدفعة أو برابط الدعوة دون حساب. هويتهم مرتبطة بالمتصفح والجهاز اللذين سجّلوا منهما، فليستخدموا الجهاز نفسه يوم الورشة.

## النسخ الاحتياطي
- من لوحة المدير: «نسخة احتياطية» تنزّل كل البيانات بصيغة JSON.
- Firestore يحتفظ بإمكان الاستعادة لنقطة زمنية خلال 7 أيام (يُفعَّل من إعدادات قاعدة البيانات).
