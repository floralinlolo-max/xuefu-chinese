'use strict';
/* 線上測驗共用：Firebase 連線、資料讀寫、閱卷。
   和「班級百寶箱」「我的閱讀日曆」共用同一個 Firebase 專案（class-toolbox-3104d）。
   這幾個值是公開的識別碼，資料安不安全靠的是 Firestore 規則（../firebase/firestore.rules 裡的 cqQuizzes 段落）。

   資料：
   cqQuizzes/{id}             測驗：{ title, code 班級代碼, seats 座號上限, open 開放作答, showAnswer 交卷後看答案,
                                     questions[], groups[], owner, at,
                                     resets{座號: 老師刪卷的時間}（學生頁看到比自己交卷晚，就清掉裝置上的舊成績讓他重寫） }（任何人知道 id 都能讀；只有老師能建立／修改）
   cqQuizzes/{id}/subs/{座號}  學生交卷：{ seat, code, answers{題目id: 作答}, score, correct, total, startedAt, at }
                                     （學生只能「新增」一次，不能讀、不能改；老師能看、能刪掉讓學生重寫）
   rtStudents                 閱讀日曆的學生名單 { no 座號, name 姓名 }，老師看成績時拿來對座號顯示姓名 */
const FB_CONFIG = {
  apiKey: 'AIzaSyAY5VuT0rgEelAuSxCF1w63ejFumvpx-gs',
  authDomain: 'class-toolbox-3104d.firebaseapp.com',
  projectId: 'class-toolbox-3104d',
  storageBucket: 'class-toolbox-3104d.firebasestorage.app',
  messagingSenderId: '12699614759',
  appId: '1:12699614759:web:b7b54589752bbf6f02d802'
};
const FB_SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';

const Cloud = (() => {
  const lower = s => String(s || '').trim().toLowerCase();
  const loadScript = src => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s);
  });
  let auth = null, fs = null, ready = null;

  // 本機測試：localhost 加上 localStorage.cqFake = '1' 時，改用存在瀏覽器裡的假資料庫（../工具/cloud-fake.js）
  const fake = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && localStorage.getItem('cqFake') === '1';

  function init(needAuth) {
    if (ready) return ready;
    ready = (async () => {
      if (!/^https?:$/.test(location.protocol)) throw new Error('要用網址打開，不能直接雙擊檔案。');
      if (fake) {
        await loadScript(new URL('../工具/cloud-fake.js', location.href).href);
      } else {
        const files = ['firebase-app-compat.js', 'firebase-firestore-compat.js'];
        if (needAuth) files.splice(1, 0, 'firebase-auth-compat.js');
        for (const f of files) await loadScript(FB_SDK + f);
      }
      if (!firebase.apps.length) firebase.initializeApp(FB_CONFIG);
      fs = firebase.firestore();
      if (needAuth) auth = firebase.auth();
    })();
    return ready;
  }

  async function getDoc(path) {
    try { const s = await fs.doc(path).get(); return s.exists ? s.data() : null; }
    catch (e) { if (e.code === 'permission-denied') return null; throw e; }
  }

  // 老師登入：回傳 { state: 'login' | 'admin' | 'denied' | 'noowner', email }
  function watchTeacher(cb) {
    auth.onAuthStateChanged(async u => {
      if (!u) return cb({ state: 'login' });
      const email = lower(u.email);
      try {
        const owner = await getDoc('config/owner');
        let admin = !!owner && lower(owner.email) === email;
        if (!admin) { const m = await getDoc('members/' + email); admin = !!m && m.role === 'admin'; }
        cb({ state: admin ? 'admin' : owner ? 'denied' : 'noowner', email });
      } catch (e) { cb({ state: 'error', email, error: e }); }
    });
  }
  async function signIn() {
    const p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    await auth.signInWithPopup(p);
  }
  const signOut = () => auth.signOut();
  const setOwner = email => fs.doc('config/owner').set({ email, at: Date.now() });

  const newId = () => {
    const a = 'abcdefghijkmnpqrstuvwxyz23456789';
    let s = ''; for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)];
    return s;
  };
  async function createQuiz(data) { const id = newId(); await fs.doc('cqQuizzes/' + id).set({ ...data, at: Date.now() }); return id; }
  const getQuiz = id => getDoc('cqQuizzes/' + id);
  const updateQuiz = (id, patch) => fs.doc('cqQuizzes/' + id).update(patch);
  async function deleteQuiz(id) {
    const subs = await fs.collection('cqQuizzes/' + id + '/subs').get();
    for (const d of subs.docs) await d.ref.delete();
    await fs.doc('cqQuizzes/' + id).delete();
  }
  async function listQuizzes() {
    const s = await fs.collection('cqQuizzes').get();
    return s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
  }
  function watchSubs(id, cb, fail) {
    return fs.collection('cqQuizzes/' + id + '/subs').onSnapshot(s => cb(s.docs.map(d => d.data())), fail);
  }
  const deleteSub = (id, seat) => fs.doc('cqQuizzes/' + id + '/subs/' + seat).delete();
  // 學生交卷：同一個座號只能交一次（規則擋住），失敗時丟出 { code: 'already' | 'closed' | ... }
  async function submit(id, sub) {
    try { await fs.doc('cqQuizzes/' + id + '/subs/' + sub.seat).set(sub); }
    catch (e) {
      if (e.code === 'permission-denied') {
        const q = await getQuiz(id).catch(() => null);
        const err = new Error(q && !q.open ? 'closed' : 'already'); err.code = err.message; throw err;
      }
      throw e;
    }
  }
  async function roster() {
    try {
      const s = await fs.collection('rtStudents').get();
      const m = {}; s.forEach(d => { const r = d.data(); if (r.no !== '' && r.no != null) m[String(r.no)] = r.name || ''; });
      return m;
    } catch { return {}; }
  }

  return { init, watchTeacher, signIn, signOut, setOwner, createQuiz, getQuiz, updateQuiz, deleteQuiz, listQuizzes, watchSubs, deleteSub, submit, roster, isFake: fake };
})();

/* ---------- 閱卷（學生頁和老師頁共用） ---------- */
const Grade = (() => {
  const norm = s => String(s ?? '').replace(/[\s　（）()、，,。．.]/g, '');
  // 填充題的標準答案，例如「ㄩㄣˊ（雲）」→ 接受「ㄩㄣˊ」或「雲」；「到」→ 接受「到」
  function acceptable(q) {
    const t = String(q.answerText || '');
    const m = t.match(/^(.*?)（(.*?)）$/);
    return (m ? [m[1], m[2]] : [t]).map(norm).filter(Boolean);
  }
  function isRight(q, a) {
    if (a == null || a === '') return false;
    if (q.type === 'fill') return acceptable(q).includes(norm(a));
    return Number(a) === q.answer;
  }
  function score(questions, answers) {
    const total = questions.length;
    const correct = questions.filter(q => isRight(q, answers[q.id])).length;
    return { total, correct, score: total ? Math.round(correct / total * 100) : 0 };
  }
  return { isRight, score };
})();

/* ---------- 題目文字顯示（和 app.js 的標記規則相同） ---------- */
const Txt = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // __底線__、[[方框]]、**粗斜體**、4 個以上底線 = 填空線、換行
  const fmt = s => esc(s)
    .replace(/_{4,}/g, '<span class="blank"></span>')
    .replace(/__(.+?)__/g, '<u>$1</u>')
    .replace(/\[\[(.+?)\]\]/g, '<span class="box">$1</span>')
    .replace(/\*\*(.+?)\*\*/g, '<em class="bi">$1</em>')
    .replace(/\n/g, '<br>');
  const NO = ['', '①', '②', '③', '④'];
  const GRADE = ['', '一年級', '二年級', '三年級', '四年級', '五年級', '六年級'];
  return { esc, fmt, NO, GRADE };
})();
