// firebase-config.js
// إعدادات Firebase — ده الملف الوحيد اللي فيه بيانات مشروعك

const firebaseConfig = {
  apiKey: "AIzaSyDBhDy68ec0llW7VAtM308r0XA7vO_BqY0",
  authDomain: "secret-room-game.firebaseapp.com",
  databaseURL: "https://secret-room-game-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "secret-room-game",
  storageBucket: "secret-room-game.firebasestorage.app",
  messagingSenderId: "324040359846",
  appId: "1:324040359846:web:184a3e5ed150b075f31967",
  measurementId: "G-MPSFM710DB"
};

// هنستخدم نسخة الـ compat (عشان تشتغل بـ script tag عادي بدون build)
firebase.initializeApp(firebaseConfig);
const db = firebase.database();