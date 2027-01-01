'use strict';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

const LABELS = {
  syn: ['近义词', '同义词', '近义', '同义', '同类总结语', '同类说法', '同类俚语', '同类'],
  ant: ['反义词', '反义', '相反'],
  cmp: ['注意区分', '对比', '区别', '区分', '强度'],
  ex: ['常见句式', '常见搭配', '常见', '句式', '搭配', '用法', '例句', '例如', '例子', '例', '变体'],
  warn: ['注意', '提醒', '拼写陷阱', '拼写'],
  misc: ['备注', '另一个常见义', '另一个字面义', '字面义', '字面画面', '本义', '原义', '比喻义', '相关词', '相关', '派生', '词源', '读音', '画面', '拆词', '词根', '同源词', '同源', '变形', '重音', '原因', '补充', '另']
};
const LABEL_LIST = Object.entries(LABELS).flatMap(([k, a]) => a.map(w => [w, k])).sort((a, b) => b[0].length - a[0].length);
const LABEL_KIND = new Map(LABEL_LIST);
const LABEL_RE = new RegExp('^(' + LABEL_LIST.map(x => x[0]).join('|') + ')[^：。\\n]{0,24}：');
const NUM_RE = /^([①-⑩])\s*/;
const HEADWORD_RE = /^[A-Za-z][^：。\n]{0,48}：/;

// 一行一块；①② 悬挂缩进；"· " 开头为列表项；近义/反义/对比/例/注意等标签加粗配色，英文词条加粗
function richHtml(s) {
  return String(s ?? '').split('\n').filter(l => l.trim()).map(raw => {
    let line = raw, cls = 'ml', num = '', m;
    if ((m = line.match(NUM_RE))) { num = m[1]; line = line.slice(m[0].length); cls += ' nl'; }
    else if (line.startsWith('· ')) { line = line.slice(2); cls += ' bl'; }
    let head = '', headCls = '';
    if ((m = line.match(LABEL_RE))) { head = m[0]; headCls = 'lbl lbl-' + LABEL_KIND.get(m[1]); }
    else if ((m = line.match(HEADWORD_RE))) { head = m[0]; headCls = 'hw'; }
    return `<div class="${cls}">${num ? `<span class="nb">${num}</span>` : ''}${head ? `<b class="${headCls}">${esc(head)}</b>` : ''}${esc(line.slice(head.length))}</div>`;
  }).join('');
}

const state = {
  meta: {title: 'English Expression Toolkit', subtitle: '英语表达速查手册'},
  categories: [],
  store: new Map(),   // id -> 表达数据
  pending: new Set(), // 还没写入磁盘的新表达 id
  modified: new Set(),// 已存在、被修改过的表达 id
  words: [],          // 生词本（按顺序文件排列）
  wordsPending: new Set(),   // 还没写入磁盘的新生词 id
  wordsModified: new Set(),  // 已存在、被修改过的生词 id
  dirty: false,
  wordsDirty: false,
  editing: false,
  view: 'expr',
  sort: 'category'    // category | date
};
let currentFilter = 'all';
let drag = null;

/* ---------- 加载 ---------- */
async function loadExpression(id) {
  try {
    const res = await fetch(`sections/${encodeURIComponent(id)}.html`, {cache: 'no-store'});
    if (!res.ok) throw new Error(res.status);
    const m = /<script type="application\/json" id="expression-data">([\s\S]*?)<\/script>/.exec(await res.text());
    if (!m) throw new Error('no data');
    state.store.set(id, JSON.parse(m[1]));
  } catch {
    state.store.set(id, {id, title: id, tag: '', meaning: '（找不到 sections/' + id + '.html）', use: '', examples: [], missing: true});
  }
}

async function loadWord(id) {
  try {
    const res = await fetch(`words/${encodeURIComponent(id)}.html`, {cache: 'no-store'});
    if (!res.ok) throw new Error(res.status);
    const m = /<script type="application\/json" id="word-data">([\s\S]*?)<\/script>/.exec(await res.text());
    if (!m) throw new Error('no data');
    return JSON.parse(m[1]);
  } catch {
    return {id, word: id, meaning: '（找不到 words/' + id + '.html）', examples: [], missing: true};
  }
}

async function load() {
  const res = await fetch('categories.json', {cache: 'no-store'});
  const data = await res.json();
  state.meta = {title: data.title, subtitle: data.subtitle};
  state.categories = data.categories || [];
  state.store = new Map();
  state.pending = new Set();
  state.modified = new Set();
  const ids = [...new Set(state.categories.flatMap(c => c.items))];
  await Promise.all(ids.map(loadExpression));
  state.wordsPending = new Set();
  state.wordsModified = new Set();
  try {
    const wr = await fetch('words-order.json', {cache: 'no-store'});
    const order = wr.ok ? [...new Set((await wr.json()).words || [])] : [];
    state.words = await Promise.all(order.map(loadWord));
  } catch { state.words = []; }
  setDirty(false);
  setWordsDirty(false);
  render();
}

/* ---------- 渲染 ---------- */
function searchText(d) {
  return [d.title, d.tag, d.meaning, d.use, ...d.examples.flatMap(e => [e.en, e.zh])].join(' ').toLowerCase();
}

function toneOf(tag) {
  for (const t of ['职场', '比喻', '句式']) if (tag.includes(t)) return t;
  if (tag.includes('正式') || tag.includes('书面')) return '正式';
  if (tag.includes('口语')) return '口语';
  return '通用';
}

function headingHtml(name) {
  const m = /^(\S+)\s·\s(.+)$/.exec(name);
  return m ? `<span class="num">${esc(m[1])}</span><span>${esc(m[2])}</span>` : esc(name);
}

function cardHtml(id) {
  const d = state.store.get(id);
  if (!d) return '';
  const pending = state.pending.has(id);
  const title = state.editing || pending ? `<span>${esc(d.title)}</span>` : `<a href="sections/${encodeURIComponent(id)}.html">${esc(d.title)}</a>`;
  return `<article class="card${pending ? ' unsaved' : ''}" data-id="${esc(id)}" data-search="${esc(searchText(d))}"${state.editing ? ' draggable="true"' : ''}>
<button type="button" class="edit-btn edit-only" data-act="edit-card" title="编辑这条表达">编辑</button><button type="button" class="del edit-only" data-act="del-card" title="从该分类移除">×</button>
<div class="card-top"><h3>${title}${pending ? ' <small>（未保存）</small>' : state.modified.has(id) ? ' <small>（已修改，未保存）</small>' : ''}</h3>${d.tag ? `<span class="tag" data-tone="${toneOf(d.tag)}">${esc(d.tag)}</span>` : ''}</div>
<div class="meaning">${richHtml(d.meaning)}</div>
${d.use ? `<p class="use"><strong>快速定位：</strong>${esc(d.use)}</p>` : ''}
<div class="examples">${d.examples.map(e => `<div class="example"><div class="en">${esc(e.en)}</div><div class="zh">${esc(e.zh)}</div></div>`).join('')}</div>
${d.added ? `<div class="added">${esc(d.added)}</div>` : ''}
</article>`;
}

function dateLabel(date) {
  if (!date) return '未记录日期';
  const d = new Date();
  const fmt = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  if (date === fmt(d)) return `${date}（今天）`;
  d.setDate(d.getDate() - 1);
  return date === fmt(d) ? `${date}（昨天）` : date;
}

function renderSections() {
  if (state.sort === 'date' && !state.editing) { renderByDate(); return; }
  $('sections').innerHTML = state.categories.map(c => `<section class="section" data-cat="${esc(c.id)}">
<div class="cat-head"><span class="handle" title="拖动调整分类顺序">⋮⋮ 分类</span><h2>${headingHtml(c.name)}</h2><input type="text" class="cat-name" value="${esc(c.name)}" aria-label="分类名称"><button type="button" class="edit-only" data-act="del-cat">删除分类</button></div>
<div class="cards">${c.items.map(cardHtml).join('')}</div>
</section>`).join('');
}

function renderByDate() {
  const ids = [...new Set(state.categories.flatMap(c => c.items))].filter(id => state.store.has(id));
  const groups = new Map();
  ids.forEach(id => {
    const date = state.store.get(id).added || '';
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(id);
  });
  const dates = [...groups.keys()].sort((a, b) => (b || '').localeCompare(a || ''));
  $('sections').innerHTML = dates.map(date => `<section class="section date-group" data-date="${esc(date)}">
<div class="cat-head"><h2><span class="num">${esc(date ? date.slice(5) : '?')}</span><span>${esc(dateLabel(date))} · ${groups.get(date).length} 条</span></h2></div>
<div class="cards">${groups.get(date).map(cardHtml).join('')}</div>
</section>`).join('');
}

function updateSortUI() {
  $('sortMode').value = state.editing ? 'category' : state.sort;
  $('sortMode').disabled = state.editing;
  $('sortMode').title = state.editing ? '编辑模式下按分类显示，退出编辑后可按时间排序' : '';
}
$('sortMode').addEventListener('change', e => {
  state.sort = e.target.value === 'date' ? 'date' : 'category';
  try { localStorage.setItem('sortMode', state.sort); } catch {}
  render();
});

function shortTitle(t) {
  const p = t.split(' / ');
  return p.length > 2 ? p.slice(0, 2).join(' / ') + ' …' : t;
}

function renderQuick() {
  $('quick-body').innerHTML = state.categories.map(cat => {
    const rows = cat.items.map(id => state.store.get(id)).filter(Boolean).map(d => {
      const want = (d.use || d.meaning).replace(/（同义表达）$/, '');
      return `<li class="q-row" data-search="${esc(searchText(d))}"><span class="q-want">${esc(want)}</span><a class="q-say" href="#e-${esc(d.id)}" data-jump="${esc(d.id)}">${esc(shortTitle(d.title))}</a><button class="copy" type="button" data-copy="${esc(d.title)}" aria-label="复制表达">复制</button></li>`;
    }).join('');
    return rows ? `<details class="q-group" open><summary>${headingHtml(cat.name)}</summary><ul>${rows}</ul></details>` : '';
  }).join('');
}

document.addEventListener('click', e => {
  const a = e.target.closest('[data-jump]');
  if (!a) return;
  e.preventDefault();
  const card = document.querySelector(`#sections .card[data-id="${CSS.escape(a.dataset.jump)}"]`);
  if (!card) return;
  card.scrollIntoView({behavior: 'smooth', block: 'center'});
  card.classList.remove('flash');
  void card.offsetWidth;
  card.classList.add('flash');
});

const wordSearchText = w => [w.word, w.phonetic, w.pos, w.meaning, w.note, ...(w.items || []).flatMap(it => [it.word, it.meaning]), w.mnemonic, w.syllables, ...(w.examples || []).flatMap(e => [e.en, e.zh])].join(' ').toLowerCase();

function syllablesHtml(str) {
  return str.split(/([-·\s/()]+)/).map(t => /^[A-Z]{2,}$/.test(t) ? `<b class="stress">${esc(t.toLowerCase())}</b>` : esc(t)).join('');
}

function wordCardHtml(w) {
  const pending = state.wordsPending.has(w.id);
  const title = state.editing || pending || w.missing ? `<span>${esc(w.word)}</span>` : `<a href="words/${encodeURIComponent(w.id)}.html">${esc(w.word)}</a>`;
  const mark = pending ? ' <small>（未保存）</small>' : state.wordsModified.has(w.id) ? ' <small>（已修改，未保存）</small>' : '';
  return `<article class="card word-card${w.hard ? ' hard' : ''}${pending ? ' unsaved' : ''}" data-id="${esc(w.id)}" data-search="${esc(wordSearchText(w))}">
<button type="button" class="edit-btn edit-only" data-act="edit-word" title="编辑这个生词">编辑</button><button type="button" class="del edit-only" data-act="del-word" title="删除这个生词">×</button>
${w.hard ? '<div class="hard-badge">重点词 · 反复复习</div>' : ''}
<div class="card-top"><h3 class="word">${title}${mark}</h3>${w.pos ? `<span class="tag" data-tone="通用">${esc(w.pos)}</span>` : ''}</div>
${w.syllables ? `<div class="syll">${syllablesHtml(w.syllables)}</div>` : ''}
${(w.items || []).length ? `<div class="wi-chips">${w.items.map(it => `<button type="button" class="speak" data-speak="${esc(it.word)}" title="朗读">▶ ${esc(it.word)}</button>`).join('')}</div>` : ''}
${w.phonetic ? `<div class="phon"><span class="ipa">${esc(w.phonetic)}</span><button type="button" class="speak" data-speak="${esc(w.word)}" title="朗读">▶ 发音</button></div>` : ''}
<div class="meaning">${richHtml(w.meaning)}</div>
${w.mnemonic ? `<div class="mnemonic"><strong>记忆法</strong><div class="rich">${richHtml(w.mnemonic)}</div></div>` : ''}
${w.note ? `<div class="note"><strong>补充</strong><div class="rich">${richHtml(w.note)}</div></div>` : ''}
<div class="examples">${(w.examples || []).map(e => `<div class="example"><div class="en">${esc(e.en)}</div><div class="zh">${esc(e.zh)}</div></div>`).join('')}</div>
${w.added ? `<div class="added">${esc(w.added)}</div>` : ''}
</article>`;
}

function renderWords() {
  const hard = state.words.filter(w => w.hard), rest = state.words.filter(w => !w.hard);
  $('words-hard').innerHTML = hard.map(wordCardHtml).join('');
  $('words-list').innerHTML = rest.map(wordCardHtml).join('');
  $('words-hard-wrap').hidden = !hard.length;
  $('words-rest-title').hidden = !hard.length || !rest.length;
}

function setView(v) {
  state.view = v;
  $('view-expr').hidden = v !== 'expr';
  $('view-words').hidden = v !== 'words';
  $('filters').hidden = v !== 'expr';
  $('addExpr').hidden = $('addCat').hidden = v !== 'expr';
  $('addWord').hidden = v !== 'words';
  $('sortMode').hidden = v !== 'expr';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $('search').placeholder = v === 'words' ? '搜索单词或中文释义，例如：mitigate、缓解' : '搜索中文意思或英文表达，例如：尝试、归根结底、suck';
  try { history.replaceState(null, '', v === 'words' ? '#words' : location.pathname + location.search); } catch {}
  applyFilter();
}
$('tabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) setView(b.dataset.view);
});

function applyWordsFilter() {
  const q = $('search').value.trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll('#view-words .card').forEach(card => {
    const match = !q || (card.dataset.search || '').includes(q);
    card.style.display = match ? '' : 'none';
    if (match) shown++;
  });
  const anyVisible = sel => [...document.querySelectorAll(sel + ' .card')].some(c => c.style.display !== 'none');
  $('words-hard-wrap').style.display = anyVisible('#words-hard') ? '' : 'none';
  $('words-rest-title').style.display = anyVisible('#words-hard') && anyVisible('#words-list') ? '' : 'none';
  const empty = $('words-empty');
  empty.style.display = shown === 0 ? 'block' : 'none';
  empty.textContent = state.words.length ? '没有找到匹配的生词。' : '还没有生词。进入编辑模式，点“新增生词”开始记录。';
  $('resultCount').textContent = (state.editing ? '编辑模式 · ' : '') + (q ? `找到 ${shown} 个生词` : `共 ${state.words.length} 个生词`);
}

function render() {
  updateSortUI();
  renderQuick();
  renderSections();
  renderWords();
  applyFilter();
}

/* ---------- 搜索 / 过滤 ---------- */
function applyFilter() {
  if (state.view === 'words') { applyWordsFilter(); return; }
  const q = $('search').value.trim().toLowerCase();
  const filter = currentFilter;
  const filtering = !!q || filter !== 'all';
  let shown = 0;
  const cards = [...document.querySelectorAll('#sections .card')];
  cards.forEach(card => {
    const tag = card.querySelector('.tag')?.textContent || '';
    const filterOk = filter === 'all' || tag.includes(filter) || (filter === '正式' && (tag.includes('正式') || tag.includes('书面')));
    const match = (!q || (card.dataset.search || '').includes(q)) && filterOk;
    card.style.display = match ? '' : 'none';
    if (match) shown++;
  });
  document.querySelectorAll('#sections .section').forEach(sec => {
    const visible = [...sec.querySelectorAll('.card')].some(c => c.style.display !== 'none');
    sec.style.display = (state.editing && !filtering) || visible ? '' : 'none';
  });
  let quickShown = 0;
  document.querySelectorAll('#quick-body .q-row').forEach(row => {
    const match = (!q || (row.dataset.search || '').includes(q)) && filter === 'all';
    row.style.display = match ? '' : 'none';
    if (match) quickShown++;
  });
  document.querySelectorAll('#quick-body .q-group').forEach(g => {
    g.style.display = [...g.querySelectorAll('.q-row')].some(r => r.style.display !== 'none') ? '' : 'none';
    if (q) g.open = true;
  });
  $('quick-panel').style.display = !state.editing && state.sort === 'category' && filter === 'all' && quickShown > 0 ? '' : 'none';
  $('empty').style.display = shown === 0 && (!state.editing || filtering) ? 'block' : 'none';
  $('resultCount').textContent = state.editing
    ? `编辑模式 · ${state.categories.length} 个分类 · ${cards.length} 条表达` + (filtering ? ` · 当前筛选出 ${shown} 条` : '')
    : `找到 ${shown} 条表达` + (filter === 'all' && !q ? ' · 显示完整手册' : '');
}

$('search').addEventListener('input', applyFilter);
$('clear').addEventListener('click', () => {
  $('search').value = '';
  currentFilter = 'all';
  document.querySelectorAll('#filters button').forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
  applyFilter();
  $('search').focus();
});
$('filters').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  currentFilter = b.dataset.filter;
  document.querySelectorAll('#filters button').forEach(x => x.classList.toggle('active', x === b));
  applyFilter();
});

/* ---------- 复制 ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('.copy');
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = '已复制'; setTimeout(() => b.textContent = '复制', 1200); }
  catch { b.textContent = '请手动复制'; }
});

/* ---------- 编辑状态 ---------- */
function toast(msg, isErr) {
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), isErr ? 5000 : 2800);
}

function refreshDirtyUI() {
  const any = state.dirty || state.wordsDirty;
  $('save').disabled = !any;
  $('dirtyState').textContent = any ? '有未保存的修改' : '没有修改';
  $('dirtyState').classList.toggle('clean', !any);
}
function setDirty(v = true) { state.dirty = v; refreshDirtyUI(); }
function setWordsDirty(v = true) { state.wordsDirty = v; refreshDirtyUI(); }

async function ping() {
  try { const r = await fetch('/api/ping', {cache: 'no-store'}); return r.ok && (await r.json()).ok === true; }
  catch { return false; }
}

$('editToggle').addEventListener('click', async () => {
  if (!state.editing) {
    if (!(await ping())) { toast('没有检测到编辑服务。请先运行 node server.js（或双击 start.bat），再通过 http://localhost:8787 打开本页。', true); return; }
    state.editing = true;
  } else {
    if ((state.dirty || state.wordsDirty) && !confirm('还有未保存的修改，退出编辑模式会丢弃这些修改。确定退出吗？')) return;
    state.editing = false;
    document.body.classList.remove('editing');
    $('editToggle').textContent = '编辑';
    await load();
    return;
  }
  document.body.classList.add('editing');
  $('editToggle').textContent = '退出编辑';
  render();
});

$('discard').addEventListener('click', async () => {
  if ((state.dirty || state.wordsDirty) && !confirm('放弃所有未保存的修改？')) return;
  await load();
});

async function post(url, body) {
  const res = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || res.status);
  return out;
}

async function save() {
  if (!state.dirty && !state.wordsDirty) return;
  $('save').disabled = true;
  try {
    let out = {};
    if (state.dirty) {
      const referenced = new Set(state.categories.flatMap(c => c.items));
      const expressions = {};
      state.pending.forEach(id => { if (referenced.has(id)) expressions[id] = state.store.get(id); });
      const updated = {};
      state.modified.forEach(id => { if (referenced.has(id) && !state.pending.has(id)) updated[id] = state.store.get(id); });
      out = await post('/api/save', {catalog: {...state.meta, categories: state.categories}, expressions, updated});
    }
    let wout = {};
    if (state.wordsDirty) {
      const ids = new Set(state.words.map(w => w.id));
      const words = {};
      state.wordsPending.forEach(id => { if (ids.has(id)) words[id] = state.words.find(w => w.id === id); });
      const updated = {};
      state.wordsModified.forEach(id => { if (ids.has(id) && !state.wordsPending.has(id)) updated[id] = state.words.find(w => w.id === id); });
      wout = await post('/api/words', {order: state.words.map(w => w.id), words, updated});
    }
    await load();
    const n = (out.trashed?.length || 0) + (wout.trashed?.length || 0);
    toast('已保存' + (n ? `（${n} 个不再使用的页面已移到 _deleted/ 目录）` : ''));
  } catch (err) {
    refreshDirtyUI();
    toast('保存失败：' + err.message, true);
  }
}
$('save').addEventListener('click', save);
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.editing) { e.preventDefault(); save(); }
});
window.addEventListener('beforeunload', e => { if (state.dirty || state.wordsDirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- 删除 / 重命名 / 新增分类 ---------- */
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn || !state.editing) return;
  const act = btn.dataset.act;
  if (act === 'del-card') {
    const cat = state.categories.find(c => c.id === btn.closest('.section').dataset.cat);
    cat.items = cat.items.filter(id => id !== btn.closest('.card').dataset.id);
    setDirty(); render();
  } else if (act === 'edit-card') {
    openExprDialog(btn.closest('.card').dataset.id);
  } else if (act === 'edit-word') {
    openWordDialog(btn.closest('.card').dataset.id);
  } else if (act === 'del-word') {
    const w = state.words.find(x => x.id === btn.closest('.card').dataset.id);
    if (!w || !confirm(`删除生词 “${w.word}”？`)) return;
    state.words = state.words.filter(x => x !== w);
    state.wordsPending.delete(w.id);
    state.wordsModified.delete(w.id);
    setWordsDirty(); render();
  } else if (act === 'del-cat') {
    const cat = state.categories.find(c => c.id === btn.closest('.section').dataset.cat);
    if (!confirm(`删除分类“${cat.name}”？\n其中 ${cat.items.length} 条表达会从该分类移除；若它们不在其他分类中，保存时对应页面会被移到 sections/_deleted/。`)) return;
    state.categories = state.categories.filter(c => c !== cat);
    setDirty(); render();
  }
});

$('sections').addEventListener('input', e => {
  if (!e.target.classList.contains('cat-name')) return;
  const cat = state.categories.find(c => c.id === e.target.closest('.section').dataset.cat);
  cat.name = e.target.value;
  setDirty();
});

$('addCat').addEventListener('click', () => {
  const name = (prompt('新分类名称（例如：15 · 情绪与感受）') || '').trim();
  if (!name) return;
  state.categories.push({id: 'c' + Date.now().toString(36), name, items: []});
  setDirty(); render();
  document.querySelector('#sections .section:last-child')?.scrollIntoView({behavior: 'smooth', block: 'center'});
});

/* ---------- 新增表达 ---------- */
const dlg = $('exprDialog');

function addExampleRow(en = '', zh = '', box = $('fExamples')) {
  const row = document.createElement('div');
  row.className = 'ex-row';
  row.innerHTML = '<input type="text" class="ex-en" placeholder="English example"><input type="text" class="ex-zh" placeholder="中文翻译"><button type="button" title="删除这条例句">×</button>';
  row.querySelector('.ex-en').value = en;
  row.querySelector('.ex-zh').value = zh;
  row.querySelector('button').addEventListener('click', () => row.remove());
  box.appendChild(row);
}
$('fAddEx').addEventListener('click', () => addExampleRow());
$('fCancel').addEventListener('click', () => dlg.close());

let editingId = null;

function openExprDialog(id = null) {
  editingId = id;
  const d = id ? state.store.get(id) : null;
  $('exprForm').reset();
  $('dlgTitle').textContent = d ? '编辑表达' : '新增表达';
  $('fSubmit').textContent = d ? '保存修改' : '添加';
  $('fCatField').style.display = d ? 'none' : '';
  $('fCat').required = !d;
  if (!d) $('fCat').innerHTML = state.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  $('fExamples').innerHTML = '';
  if (d) {
    $('fTitle').value = d.title; $('fTag').value = d.tag; $('fMeaning').value = d.meaning; $('fUse').value = d.use;
    d.examples.forEach(x => addExampleRow(x.en, x.zh));
    if (!d.examples.length) addExampleRow();
  } else { addExampleRow(); addExampleRow(); }
  dlg.showModal();
  $('fTitle').focus();
}

$('addExpr').addEventListener('click', () => {
  if (!state.categories.length) { toast('请先新增一个分类', true); return; }
  openExprDialog();
});

function makeId(title) {
  let base = title.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  if (!base) base = 'expr-' + Date.now().toString(36);
  let id = base, n = 2;
  while (state.store.has(id)) id = `${base}-${n++}`;
  return id;
}

$('exprForm').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('fTitle').value.trim(), meaning = $('fMeaning').value.trim();
  if (!title || !meaning) return;
  const examples = [...document.querySelectorAll('#fExamples .ex-row')]
    .map(r => ({en: r.querySelector('.ex-en').value.trim(), zh: r.querySelector('.ex-zh').value.trim()}))
    .filter(x => x.en || x.zh);
  const fields = {title, tag: $('fTag').value.trim(), meaning, use: $('fUse').value.trim(), examples};
  if (editingId) {
    state.store.set(editingId, {...state.store.get(editingId), ...fields});
    if (!state.pending.has(editingId)) state.modified.add(editingId);
    dlg.close();
    setDirty(); render();
    return;
  }
  const data = {id: makeId(title), ...fields, added: todayStr()};
  state.store.set(data.id, data);
  state.pending.add(data.id);
  state.categories.find(c => c.id === $('fCat').value).items.push(data.id);
  dlg.close();
  $('search').value = '';
  currentFilter = 'all';
  document.querySelectorAll('#filters button').forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
  setDirty(); render();
  const el = document.querySelector(`.card[data-id="${CSS.escape(data.id)}"]`);
  el?.scrollIntoView({behavior: 'smooth', block: 'center'});
});

/* ---------- 生词本 ---------- */
const wdlg = $('wordDialog');
let editingWordId = null;
$('wAddEx').addEventListener('click', () => addExampleRow('', '', $('wExamples')));
$('wCancel').addEventListener('click', () => wdlg.close());

function openWordDialog(id = null) {
  editingWordId = id;
  const w = id ? state.words.find(x => x.id === id) : null;
  $('wordForm').reset();
  $('wDlgTitle').textContent = w ? '编辑生词' : '新增生词';
  $('wSubmit').textContent = w ? '保存修改' : '添加';
  $('wExamples').innerHTML = '';
  if (w) {
    $('wWord').value = w.word; $('wPhon').value = w.phonetic || ''; $('wPos').value = w.pos || '';
    $('wMeaning').value = w.meaning; $('wNote').value = w.note || '';
    $('wSyll').value = w.syllables || ''; $('wMnemo').value = w.mnemonic || ''; $('wHard').checked = !!w.hard;
    (w.examples || []).forEach(x => addExampleRow(x.en, x.zh, $('wExamples')));
    if (!(w.examples || []).length) addExampleRow('', '', $('wExamples'));
  } else { addExampleRow('', '', $('wExamples')); addExampleRow('', '', $('wExamples')); }
  wdlg.showModal();
  $('wWord').focus();
}
$('addWord').addEventListener('click', () => openWordDialog());

function makeWordId(word) {
  let base = word.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'w-' + Date.now().toString(36);
  let id = base, n = 2;
  while (state.words.some(x => x.id === id)) id = `${base}-${n++}`;
  return id;
}

const todayStr = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

$('wordForm').addEventListener('submit', e => {
  e.preventDefault();
  const word = $('wWord').value.trim(), meaning = $('wMeaning').value.trim();
  if (!word || !meaning) return;
  const examples = [...document.querySelectorAll('#wExamples .ex-row')]
    .map(r => ({en: r.querySelector('.ex-en').value.trim(), zh: r.querySelector('.ex-zh').value.trim()}))
    .filter(x => x.en || x.zh);
  const fields = {word, phonetic: $('wPhon').value.trim(), pos: $('wPos').value.trim(), syllables: $('wSyll').value.trim(), meaning, mnemonic: $('wMnemo').value.trim(), note: $('wNote').value.trim(), hard: $('wHard').checked, examples};
  if (editingWordId) {
    Object.assign(state.words.find(x => x.id === editingWordId), fields);
    if (!state.wordsPending.has(editingWordId)) state.wordsModified.add(editingWordId);
  } else {
    const data = {id: makeWordId(word), ...fields, added: todayStr()};
    state.words.unshift(data);
    state.wordsPending.add(data.id);
  }
  wdlg.close();
  $('search').value = '';
  setWordsDirty(); render();
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-speak]');
  if (!b) return;
  if (!('speechSynthesis' in window)) { toast('当前浏览器不支持朗读', true); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(b.dataset.speak);
  u.lang = 'en-US';
  u.rate = 0.9;
  speechSynthesis.speak(u);
});

/* ---------- 拖曳排序 ---------- */
const place = (container, el, ref) => {
  if (ref === el || (el.parentNode === container && el.nextSibling === ref)) return;
  container.insertBefore(el, ref);
};
const afterByY = (e, el) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
const afterByXY = (e, el) => {
  if (window.innerWidth <= 700) return afterByY(e, el);
  const r = el.getBoundingClientRect();
  return e.clientX > r.left + r.width / 2;
};

document.addEventListener('mousedown', e => {
  const h = e.target.closest('.handle');
  if (h && state.editing) h.closest('.section').draggable = true;
});
document.addEventListener('mouseup', () => document.querySelectorAll('.section[draggable]').forEach(s => s.removeAttribute('draggable')));

document.addEventListener('dragstart', e => {
  if (!state.editing) return;
  const el = e.target;
  if (!(el instanceof Element)) return;
  const kind = el.matches('.card') ? 'card' : el.matches('.section') ? 'cat' : null;
  if (!kind) { e.preventDefault(); return; }
  e.stopPropagation();
  drag = {kind, el};
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', '');
  setTimeout(() => el.classList.add('dragging'), 0);
}, true);

document.addEventListener('dragover', e => {
  if (!drag) return;
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;
  if (drag.kind === 'card') {
    const cont = t.closest('.cards');
    if (!cont) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const over = t.closest('.card');
    if (over && over !== drag.el) place(cont, drag.el, afterByXY(e, over) ? over.nextSibling : over);
    else if (!over && ![...cont.children].some(c => c !== drag.el)) place(cont, drag.el, null);
  } else {
    const cont = t.closest('#sections');
    if (!cont) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const over = t.closest('.section');
    if (over && over !== drag.el) place(cont, drag.el, afterByY(e, over) ? over.nextSibling : over);
  }
});

document.addEventListener('drop', e => { if (drag) e.preventDefault(); });

document.addEventListener('dragend', e => {
  if (!drag) return;
  const {kind} = drag;
  drag = null;
  document.querySelectorAll('.section[draggable]').forEach(s => s.removeAttribute('draggable'));
  if (e.dataTransfer.dropEffect === 'none') { render(); return; }   // 取消拖动：按状态重画，还原位置
  const before = JSON.stringify(state.categories);
  if (kind === 'card') {
    document.querySelectorAll('#sections .section').forEach(sec => {
      const cat = state.categories.find(c => c.id === sec.dataset.cat);
      cat.items = [...new Set([...sec.querySelectorAll('.card')].map(c => c.dataset.id))];
    });
  } else {
    state.categories = [...document.querySelectorAll('#sections .section')].map(s => state.categories.find(c => c.id === s.dataset.cat));
  }
  if (JSON.stringify(state.categories) !== before) setDirty();
  render();
});

try { if (localStorage.getItem('sortMode') === 'date') state.sort = 'date'; } catch {}
setView(location.hash === '#words' ? 'words' : 'expr');
load().catch(err => {
  $('resultCount').textContent = '加载失败：' + err.message + '（请通过 http://localhost:8787 访问，而不是直接双击打开 index.html）';
});
