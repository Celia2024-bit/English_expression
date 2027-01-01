'use strict';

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

const ID_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;

function normalize(d) {
  const str = v => (typeof v === 'string' ? v.trim() : '');
  const examples = (Array.isArray(d.examples) ? d.examples : [])
    .map(e => ({en: str(e && e.en), zh: str(e && e.zh)}))
    .filter(e => e.en || e.zh);
  const added = str(d.added);
  return {id: str(d.id), title: str(d.title), tag: str(d.tag), meaning: str(d.meaning), use: str(d.use), examples, added: /^\d{4}-\d{2}-\d{2}$/.test(added) ? added : ''};
}

function validate(d) {
  if (!ID_RE.test(d.id)) return 'id 不合法（只允许小写字母、数字和连字符）';
  if (!d.title) return '缺少英文表达';
  if (!d.meaning) return '缺少中文释义';
  return null;
}

function toneOf(tag) {
  for (const t of ['职场', '比喻', '句式']) if (tag.includes(t)) return t;
  if (tag.includes('正式') || tag.includes('书面')) return '正式';
  if (tag.includes('口语')) return '口语';
  return '通用';
}

function renderSection(raw) {
  const d = normalize(raw);
  // 转义 "<" 以免 JSON 中出现 </script>
  const json = JSON.stringify(d, null, 2).replace(/</g, '\\u003c');
  const examples = d.examples.map(e =>
    `<div class="example"><div class="en">${esc(e.en)}</div><div class="zh">${esc(e.zh)}</div></div>`).join('');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(d.title)}｜English Expression Toolkit</title>
<link rel="stylesheet" href="../style.css">
<link rel="icon" href="data:,">
</head>
<body class="detail-page">
<main class="detail-main">
<p><a class="back" href="../index.html">← 返回手册</a></p>
<article class="card detail-card">
<div class="card-top"><h1 class="detail-title">${esc(d.title)}</h1>${d.tag ? `<span class="tag" data-tone="${toneOf(d.tag)}">${esc(d.tag)}</span>` : ''}</div>
<div class="meaning">${richHtml(d.meaning)}</div>
${d.use ? `<p class="use"><strong>快速定位：</strong>${esc(d.use)}</p>` : ''}
<div class="examples">${examples}</div>
${d.added ? `<div class="added">添加于 ${esc(d.added)}</div>` : ''}
</article>
</main>
<script type="application/json" id="expression-data">
${json}
</script>
</body>
</html>
`;
}

function normalizeWord(d) {
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const added = str(d.added, 10);
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, 12).map(it => ({
      word: str(it && it.word, 100), pos: str(it && it.pos, 50), phonetic: str(it && it.phonetic, 100), syllables: str(it && it.syllables, 100),
      meaning: str(it && it.meaning, 800),
      examples: (Array.isArray(it && it.examples) ? it.examples : []).slice(0, 4).map(e => ({en: str(e && e.en, 300), zh: str(e && e.zh, 300)})).filter(e => e.en || e.zh)
    })).filter(it => it.word);
  return {
    id: str(d.id, 80),
    word: str(d.word, 100),
    phonetic: str(d.phonetic, 100),
    pos: str(d.pos, 50),
    syllables: str(d.syllables, 100),
    meaning: str(d.meaning, 2000),
    mnemonic: str(d.mnemonic, 2000),
    hard: d.hard === true,
    note: str(d.note, 1200),
    ...(items.length ? {items} : {}),
    examples: (Array.isArray(d.examples) ? d.examples : []).slice(0, 10)
      .map(e => ({en: str(e && e.en, 500), zh: str(e && e.zh, 500)})).filter(e => e.en || e.zh),
    added: /^\d{4}-\d{2}-\d{2}$/.test(added) ? added : ''
  };
}

function validateWord(d) {
  if (!ID_RE.test(d.id)) return 'id 不合法（只允许小写字母、数字和连字符）';
  if (!d.word) return '缺少单词';
  if (!d.meaning) return '缺少中文释义';
  return null;
}

const syllablesHtml = s => s.split(/([-·\s/()]+)/).map(t => /^[A-Z]{2,}$/.test(t) ? `<b class="stress">${esc(t.toLowerCase())}</b>` : esc(t)).join('');

function renderWordPage(raw) {
  const d = normalizeWord(raw);
  const json = JSON.stringify(d, null, 2).replace(/</g, '\\u003c');
  const examples = d.examples.map(e =>
    `<div class="example"><div class="en">${esc(e.en)}</div><div class="zh">${esc(e.zh)}</div></div>`).join('');
  const itemsHtml = (d.items || []).length ? `<div class="wi-list">${d.items.map(it => `<section class="wi">
<div class="wi-head"><span class="wi-word">${it.syllables ? syllablesHtml(it.syllables) : esc(it.word)}</span>${it.pos ? `<span class="tag" data-tone="通用">${esc(it.pos)}</span>` : ''}${it.phonetic ? `<span class="ipa">${esc(it.phonetic)}</span>` : ''}<button type="button" class="speak" data-speak="${esc(it.word)}" title="朗读">▶ 发音</button></div>
<div class="wi-body">${richHtml(it.meaning)}${it.examples.map(e => `<div class="wi-ex"><span class="en">${esc(e.en)}</span><span class="zh">${esc(e.zh)}</span></div>`).join('')}</div>
</section>`).join('\n')}</div>\n` : '';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(d.word)}｜English Expression Toolkit</title>
<link rel="stylesheet" href="../style.css">
<link rel="icon" href="data:,">
</head>
<body class="detail-page">
<main class="detail-main">
<p><a class="back" href="../index.html#words">← 返回生词本</a></p>
<article class="card detail-card word-card${d.hard ? ' hard' : ''}">
${d.hard ? '<div class="hard-badge">重点词 · 反复复习</div>\n' : ''}<div class="card-top"><h1 class="detail-title word">${esc(d.word)}</h1>${d.pos ? `<span class="tag" data-tone="通用">${esc(d.pos)}</span>` : ''}</div>
${d.syllables ? `<div class="syll">${syllablesHtml(d.syllables)}</div>\n` : ''}${d.phonetic ? `<div class="phon"><span class="ipa">${esc(d.phonetic)}</span><button type="button" class="speak" data-speak="${esc(d.word)}" title="朗读">▶ 发音</button></div>\n` : ''}${itemsHtml}<div class="meaning">${richHtml(d.meaning)}</div>
${d.mnemonic ? `<div class="mnemonic"><strong>记忆法</strong><div class="rich">${richHtml(d.mnemonic)}</div></div>\n` : ''}${d.note ? `<div class="note"><strong>补充</strong><div class="rich">${richHtml(d.note)}</div></div>\n` : ''}${examples ? `<div class="examples">${examples}</div>` : ''}
${d.added ? `<div class="added">添加于 ${esc(d.added)}</div>\n` : ''}</article>
</main>
<script type="application/json" id="word-data">
${json}
</script>
<script>
document.addEventListener('click', e => {
  const b = e.target.closest('[data-speak]');
  if (!b || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(b.dataset.speak);
  u.lang = 'en-US';
  u.rate = 0.9;
  speechSynthesis.speak(u);
});
</script>
</body>
</html>
`;
}

module.exports = {esc, richHtml, ID_RE, normalize, validate, renderSection, normalizeWord, validateWord, renderWordPage};
