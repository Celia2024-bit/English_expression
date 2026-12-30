'use strict';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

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
<p class="meaning">${esc(d.meaning)}</p>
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
  return {
    id: str(d.id, 80),
    word: str(d.word, 100),
    phonetic: str(d.phonetic, 100),
    pos: str(d.pos, 50),
    syllables: str(d.syllables, 100),
    meaning: str(d.meaning, 1000),
    mnemonic: str(d.mnemonic, 1500),
    hard: d.hard === true,
    note: str(d.note, 500),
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
const multiline = s => esc(s).replace(/\n/g, '<br>');

function renderWordPage(raw) {
  const d = normalizeWord(raw);
  const json = JSON.stringify(d, null, 2).replace(/</g, '\\u003c');
  const examples = d.examples.map(e =>
    `<div class="example"><div class="en">${esc(e.en)}</div><div class="zh">${esc(e.zh)}</div></div>`).join('');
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
${d.syllables ? `<div class="syll">${syllablesHtml(d.syllables)}</div>\n` : ''}${d.phonetic ? `<div class="phon"><span class="ipa">${esc(d.phonetic)}</span><button type="button" class="speak" data-speak="${esc(d.word)}" title="朗读">▶ 发音</button></div>\n` : ''}<p class="meaning">${multiline(d.meaning)}</p>
${d.mnemonic ? `<div class="mnemonic"><strong>记忆法</strong><p>${multiline(d.mnemonic)}</p></div>\n` : ''}${d.note ? `<p class="use"><strong>补充：</strong>${esc(d.note)}</p>\n` : ''}<div class="examples">${examples}</div>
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

module.exports = {esc, ID_RE, normalize, validate, renderSection, normalizeWord, validateWord, renderWordPage};
