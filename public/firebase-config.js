// إعدادات مشروع Firebase (بيانات تعريف عامة وليست سراً)
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyAGpF7qZmjCCs71kiW8ESWiuMV6pLWgG9A",
  authDomain: "caravan-rub.web.app",
  projectId: "caravan-rub",
  storageBucket: "caravan-rub.firebasestorage.app",
  messagingSenderId: "191428514951",
  appId: "1:191428514951:web:5bd404176bb4ba43115422"
};

// إعدادات المنصة
window.CARAVAN = Object.assign({
  // بريد مدير البرنامج (المالك) بحساب Google — يجب أن يطابق OWNERS() في firestore.rules
  owners: ['safwan@alfozanacademy.com', 'safwan.almahdi@gmail.com'],
  // رابط الخادم الوسيط (Apps Script) لميزات Claude — يُترك فارغاً حتى يُعدّ
  backend: '',
  url: 'https://caravan-rub.web.app/app/'
}, window.CARAVAN || {});
