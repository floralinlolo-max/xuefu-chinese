'use strict';
// 學扶國語文歷屆試題網：讀 data/questions.json 與 data/nani.json，篩選、勾選、看答案、列印

const PAGE = 20;
const GRADE_NAME = ['', '一年級', '二年級', '三年級', '四年級', '五年級', '六年級'];
const CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const NO = ['', '①', '②', '③', '④'];
const SECTIONS = ['壹', '貳', '參', '肆'];
const $ = id => document.getElementById(id);

let DATA = { questions: [], groups: [] }, NANI = { books: [] };
let groupById = {}, shown = PAGE;
const selected = new Set(JSON.parse(localStorage.getItem('chi-selected') || '[]'));
const opened = new Set();

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 文字標記：____ 空格線、__底線__、[[方框]]、**粗斜體**
const fmt = s => esc(s)
  .replace(/_{4,}/g, '<span class="blank"></span>')
  .replace(/__(.+?)__/g, '<u>$1</u>')
  .replace(/\[\[(.+?)\]\]/g, '<span class="box">$1</span>')
  .replace(/\*\*(.+?)\*\*/g, '<em class="bi">$1</em>')
  .replace(/\n/g, '<br>');
const isFill = q => q.type === 'fill';
const ansText = q => isFill(q) ? fmt(q.answerText) : `${NO[q.answer]} ${fmt(q.options[q.answer - 1])}`;
const plain = s => String(s).replace(/_{2,}|\[\[|\]\]|\*\*/g, '');

// ---------- 南一課次 ----------
function bookOf(book) { return NANI.books.find(b => b.book === book); }
function lessonInfo(book, no) {
  const b = bookOf(book); if (!b) return null;
  for (const u of b.units) { const l = u.lessons.find(x => x.no === no); if (l) return { unit: u, lesson: l }; }
  return null;
}
// 一筆對應 → 可被哪些篩選值命中、要顯示的標籤文字
function naniKeys(n) {
  const keys = [];
  if (n.lesson) {
    keys.push(`${n.book}|L|${n.lesson}`);
    const info = lessonInfo(n.book, n.lesson); if (info) keys.push(`${n.book}|S|${info.unit.unit}`);
  } else if (n.unit) {
    const sec = n.unit.trim().charAt(0);
    if (n.unit.startsWith('語文天地')) {
      keys.push(`${n.book}|T|${n.unit}`);
      const idx = CN.indexOf(n.unit.replace('語文天地', '')); if (idx >= 1) keys.push(`${n.book}|S|${SECTIONS[idx - 1]}`);
    } else if (SECTIONS.includes(sec)) keys.push(`${n.book}|S|${sec}`);
  }
  return keys;
}
function naniLabel(n) {
  if (n.lesson) {
    const info = lessonInfo(n.book, n.lesson);
    return `南一 ${n.book} 第${CN[n.lesson]}課${info ? ' ' + info.lesson.title : ''}`;
  }
  return `南一 ${n.book} ${n.unit}${n.note ? '：' + n.note : ''}`;
}
function fillLessonSelect() {
  const sel = $('fLesson'), g = Number($('fGrade').value);
  const prev = sel.value;
  if (!g) { sel.innerHTML = '<option value="">先選年級，就會列出南一上、下學期的課次</option>'; sel.disabled = true; return; }
  const grades = $('fPrev').checked && g > 1 ? [g - 1, g] : [g];
  let html = '<option value="">全部課次</option>', any = false;
  for (const gg of grades) for (const term of ['上', '下']) {
    const b = bookOf(`${gg}${term}`);
    if (!b) { html += `<optgroup label="南一 ${gg}${term}（目錄尚未提供）"></optgroup>`; continue; }
    any = true;
    html += `<optgroup label="南一 ${b.book}（${b.volume}）">`;
    b.units.forEach((u, i) => {
      html += `<option value="${b.book}|S|${u.unit}">${u.unit} ${esc(u.title)}（整個單元）</option>`;
      for (const l of u.lessons) html += `<option value="${b.book}|L|${l.no}">　第${CN[l.no]}課 ${esc(l.title)}</option>`;
      const t = `語文天地${CN[i + 1]}`;
      html += `<option value="${b.book}|T|${t}">　${t}</option>`;
    });
    html += '</optgroup>';
  }
  sel.innerHTML = html; sel.disabled = !any;
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

// ---------- 篩選 ----------
function filtered() {
  const g = Number($('fGrade').value), dom = $('fDomain').value, yr = $('fYear').value, les = $('fLesson').value;
  const text = $('fText').value.trim();
  const grades = g ? ($('fPrev').checked && g > 1 ? [g - 1, g] : [g]) : null;
  return DATA.questions.filter(q => {
    if (grades && !grades.includes(q.grade)) return false;
    if (dom && q.domain !== dom) return false;
    if (yr && q.year !== yr) return false;
    if (les && !(q.nani || []).some(n => naniKeys(n).includes(les))) return false;
    if (text) {
      const grp = q.group ? groupById[q.group] : null;
      const hay = [q.stem, q.quote, ...(q.options || []), q.answerText, q.domain, ...(q.concepts || []), q.explain,
        grp ? grp.title + grp.paragraphs.join('') + (grp.figureDesc || '') : '', ...(q.nani || []).map(naniLabel)].map(x => plain(x || '')).join(' ');
      if (!text.split(/\s+/).every(t => hay.includes(t))) return false;
    }
    return true;
  });
}

// ---------- 畫面 ----------
function passageHtml(grp, open) {
  return `<details class="passage"${open ? ' open' : ''} data-group="${grp.id}">
    <summary>閱讀文章：${esc(grp.title)}（${esc(grp.genre || '')}）</summary>
    ${grp.paragraphs.map(p => `<p>${fmt(p)}</p>`).join('')}
    ${grp.figure ? `<img src="${esc(grp.figure)}" alt="${esc(grp.figureDesc || '')}" loading="lazy">` : ''}
  </details>`;
}
function cardHtml(q) {
  const grp = q.group ? groupById[q.group] : null;
  const isOpen = opened.has(q.id);
  const groupNums = grp ? DATA.questions.filter(x => x.group === grp.id).map(x => x.number) : [];
  return `<article class="q${selected.has(q.id) ? ' sel' : ''}" data-id="${q.id}">
    <div class="q-head">
      <input type="checkbox" aria-label="勾選這題" ${selected.has(q.id) ? 'checked' : ''}>
      <span>${q.year} 年・${GRADE_NAME[q.grade]}・第 ${q.number} 題${grp ? `（題組 ${groupNums[0]}～${groupNums[groupNums.length - 1]}）` : ''}</span>
      <span class="src">${esc(q.source)}</span>
    </div>
    ${grp ? passageHtml(grp, false) : ''}
    <div class="stem">${fmt(q.stem)}</div>
    ${q.quote ? `<div class="quote">${fmt(q.quote)}</div>` : ''}
    ${q.figure ? `<img class="qfig" src="${esc(q.figure)}" alt="${esc(q.figureDesc || "")}" loading="lazy">` : ""}
    ${isFill(q) ? `<div class="fill">作答：<span class="fillbox"></span></div>` : ''}<ol class="opts">${(q.options || []).map((o, i) => `<li class="${isOpen && q.answer === i + 1 ? 'right' : ''}"><span class="no">${NO[i + 1]}</span>${fmt(o)}</li>`).join('')}</ol>
    <div class="tags">
      <span class="tag dom">${esc(q.domain)}</span>
      ${(q.concepts || []).map(c => `<span class="tag">${esc(c)}</span>`).join('')}
      ${(q.nani || []).map(n => `<span class="tag nani">${esc(naniLabel(n))}</span>`).join('')}
    </div>
    <button type="button" class="ans-btn">${isOpen ? '收起答案' : '看答案'}</button>
    ${isOpen ? `<div class="ans"><b>答案：${ansText(q)}</b><span class="badge">${q.answerSource === '官方' ? '官方答案' : 'AI 判斷'}</span>
      ${q.explain ? `<div>${fmt(q.explain)}</div><div class="note">解析為 AI 整理，僅供參考</div>` : ''}</div>` : ''}
  </article>`;
}
function render() {
  const list = filtered();
  $('count').textContent = list.length;
  $('list').innerHTML = list.length ? list.slice(0, shown).map(cardHtml).join('') : '<p class="empty">沒有符合條件的題目</p>';
  const rest = list.length - shown;
  $('more').hidden = rest <= 0;
  $('more').textContent = `顯示更多（還有 ${rest} 題）`;
  $('selCount').textContent = selected.size;
}
function saveSel() { localStorage.setItem('chi-selected', JSON.stringify([...selected])); $('selCount').textContent = selected.size; }

// ---------- 列印 ----------
function printSelected() {
  const qs = DATA.questions.filter(q => selected.has(q.id));
  if (!qs.length) { alert('請先勾選題目'); return; }
  const withAns = $('printAns').checked;
  const printedGroups = new Set();
  let html = `<h1>國語文練習卷</h1><div class="meta">班級：＿＿＿＿　座號：＿＿＿　姓名：＿＿＿＿＿＿　（共 ${qs.length} 題）</div>`;
  qs.forEach((q, i) => {
    const grp = q.group ? groupById[q.group] : null;
    if (grp && !printedGroups.has(grp.id)) {
      printedGroups.add(grp.id);
      const nums = qs.map((x, j) => x.group === grp.id ? j + 1 : 0).filter(Boolean);
      html += `<div class="pp"><b>請閱讀以下文章，並回答第 ${nums[0]}${nums.length > 1 ? '～' + nums[nums.length - 1] : ''} 題：</b>
        ${grp.paragraphs.map(p => `<p>${fmt(p)}</p>`).join('')}${grp.figure ? `<img src="${esc(grp.figure)}" alt="">` : ''}</div>`;
    }
    html += `<div class="pq">（　）${i + 1}. ${fmt(q.stem)}${q.quote ? `<div class="quote">${fmt(q.quote)}</div>` : ''}${q.figure ? `<img class="qfig" src="${esc(q.figure)}" alt="${esc(q.figureDesc || "")}" loading="lazy">` : ""}
      ${isFill(q) ? `<div class="fill">作答：<span class="fillbox"></span></div>` : ''}<ol class="opts">${(q.options || []).map((o, k) => `<li><span class="no">${NO[k + 1]}</span>${fmt(o)}</li>`).join('')}</ol></div>`;
  });
  if (withAns) {
    html += `<div class="key"><h1>參考答案</h1><table><tr><th>題號</th><th>答案</th><th>出處</th><th>解析</th></tr>
      ${qs.map((q, i) => `<tr><td>${i + 1}</td><td>${isFill(q) ? fmt(q.answerText) : NO[q.answer]}</td><td>${q.year}年 ${GRADE_NAME[q.grade]} 第${q.number}題</td><td>${fmt(q.explain || '')}</td></tr>`).join('')}</table></div>`;
  }
  $('printArea').innerHTML = html;
  const imgs = [...$('printArea').querySelectorAll('img')];
  Promise.all(imgs.map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; }))).then(() => window.print());
}

// ---------- 事件 ----------
function bind() {
  ['fGrade', 'fPrev'].forEach(id => $(id).addEventListener('change', () => { fillLessonSelect(); shown = PAGE; render(); }));
  ['fDomain', 'fYear', 'fLesson'].forEach(id => $(id).addEventListener('change', () => { shown = PAGE; render(); }));
  $('fText').addEventListener('input', () => { shown = PAGE; render(); });
  $('more').addEventListener('click', () => { shown += PAGE; render(); });
  $('selAll').addEventListener('click', () => { filtered().forEach(q => selected.add(q.id)); saveSel(); render(); });
  $('selClear').addEventListener('click', () => { selected.clear(); saveSel(); render(); });
  $('printBtn').addEventListener('click', printSelected);
  $('onlineBtn').addEventListener('click', () => {
    if (!selected.size) { alert('請先勾選題目'); return; }
    location.href = 'teacher.html#new';
  });
  // 單一檔版本（雙擊打開）沒有線上測驗，把相關按鈕藏起來
  if (window.EMBED || location.protocol === 'file:') document.querySelectorAll('.online-link').forEach(e => e.remove());
  $('list').addEventListener('click', e => {
    const card = e.target.closest('.q'); if (!card) return;
    const id = card.dataset.id;
    if (e.target.matches('input[type=checkbox]')) {
      e.target.checked ? selected.add(id) : selected.delete(id);
      card.classList.toggle('sel', e.target.checked); saveSel();
    } else if (e.target.matches('.ans-btn')) {
      opened.has(id) ? opened.delete(id) : opened.add(id);
      const passageOpen = card.querySelector('details.passage')?.open;
      card.outerHTML = cardHtml(DATA.questions.find(q => q.id === id));
      if (passageOpen) document.querySelector(`.q[data-id="${id}"] details.passage`).open = true;
    }
  });
}

async function init() {
  // 單檔版（打包時把資料內嵌在 window.EMBED）就不用 fetch，雙擊 HTML 也能開
  const [q, n] = window.EMBED ? [window.EMBED.questions, window.EMBED.nani]
    : await Promise.all([fetch('data/questions.json').then(r => r.json()), fetch('data/nani.json').then(r => r.json())]);
  DATA = q; NANI = n;
  DATA.groups.forEach(g => { groupById[g.id] = g; });
  DATA.questions.sort((a, b) => b.year - a.year || a.grade - b.grade || a.number - b.number);
  const domains = ['注音符號', '字音', '字形', '詞語', '句子', '標點符號', '閱讀理解'];
  const all = [...new Set([...domains.filter(d => DATA.questions.some(x => x.domain === d)), ...DATA.questions.map(x => x.domain)])];
  $('fDomain').insertAdjacentHTML('beforeend', all.map(d => `<option>${esc(d)}</option>`).join(''));
  const years = [...new Set(DATA.questions.map(x => x.year))].sort((a, b) => b - a);
  $('fYear').insertAdjacentHTML('beforeend', years.map(y => `<option value="${y}">${y} 年（5 月施測）</option>`).join(''));
  $('foot').textContent = `題庫資料：questions.json・更新於 ${DATA.exportedAt.replace(/-/g, '/')}・共 ${DATA.questions.length} 題｜答案取自官方答案卷；領域、課次對應與解析為 AI 整理，僅供參考`;
  bind(); render();
}
init().catch(err => { $('list').innerHTML = `<p class="empty">題庫載入失敗：${esc(err.message)}</p>`; });
