import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderCopy } from './202612172110_markdown.mjs';

test('award labels keep their punctuation and spacing separate from bold text', () => {
  const item = { markdown: '==获奖：==**入围**\n第二行\n\n==Award: ==**Shortlist**' };
  renderCopy(item);
  assert.match(item.copy, /<mark>获奖：<\/mark><strong>入围<\/strong><br>\n第二行/);
  assert.match(item.copy, /<mark>Award: <\/mark><strong>Shortlist<\/strong>/);
  assert.equal(item.strong, '入围Shortlist');
});

test('accent pairs work inside prose, strong text and links while code stays literal', () => {
  const item = { markdown: '前==红字==后，==**重点**==，[==链接==](https://redbench.art/)。\n\n`==代码==`，==未闭合' };
  renderCopy(item);
  assert.ok(item.copy.includes('前<mark>红字</mark>后'));
  assert.ok(item.copy.includes('<mark><strong>重点</strong></mark>'));
  assert.ok(item.copy.includes('<mark>链接</mark></a>'));
  assert.ok(item.copy.includes('<code>==代码==</code>，==未闭合'));
});

test('adjacent accents stay separate and their delimiters stay out of metadata', () => {
  const item = { markdown: '==甲====乙==' + '正文'.repeat(24) };
  renderCopy(item);
  assert.ok(item.copy.includes('<mark>甲</mark><mark>乙</mark>'));
  assert.equal(item.description, '甲乙' + '正文'.repeat(24));
});

test('published accents share the theme color without a highlight background', async () => {
  const home = await readFile('dist/index.html', 'utf8');
  const sheet = home.match(/href="([^"]+-site.css)"/)[1];
  const css = await readFile('dist/' + sheet, 'utf8');
  const rule = css.match(/\.copy mark\s*\{([^}]+)\}/)[1];
  assert.match(rule, /color:\s*var\(--accent\)/);
  assert.match(rule, /background:\s*transparent/);
});

test('quotes use the paragraph language across emphasis and mixed scripts', () => {
  const item = { markdown: '音乐节以"**Band for You**"为主题, 他说"Hello!"。\n\nWe kept the character "**邮**"，in print。' };
  renderCopy(item);
  assert.ok(item.copy.includes('<p lang="zh-CN">音乐节以“<strong><span lang="en">Band for You</span></strong>”为主题，'));
  assert.ok(item.copy.includes('他说“<span lang="en">Hello</span>！”'));
  assert.ok(item.copy.includes('<p lang="en">We kept the character “<strong><span lang="zh-CN">邮</span></strong>”, in print.'));
  assert.equal(item.strong, 'Band for You邮');
});

test('bilingual headings, apostrophes, decimals, links and code keep their meaning', () => {
  const item = { markdown: '中文名（作品）\nEnglish (Work)\n\n这是“**Don\'t**”的例子，比例为3.14。\n\n[说明](https://example.org/a?x=1)与 `"a,b"`。' };
  renderCopy(item);
  assert.ok(item.copy.includes('<span lang="en">English (Work)</span>'));
  assert.ok(item.copy.includes('<span lang="en">Don’t</span>'));
  assert.ok(item.copy.replace(/<[^>]+>/g, '').includes('比例为3.14。'));
  assert.ok(item.copy.includes('href="https://example.org/a?x=1"'));
  assert.ok(item.copy.includes('<code>&quot;a,b&quot;</code>'));
});

test('both scripts get their own first-choice font for shared punctuation', async () => {
  const home = await readFile('dist/index.html', 'utf8');
  const sheet = home.match(/href="([^"]+-site.css)"/)[1];
  const css = await readFile('dist/' + sheet, 'utf8');
  assert.match(css, /\.copy \[lang="zh-CN"\]\s*\{\s*font-family:\s*"HarmonyOS Sans"/);
  assert.match(css, /--latin:\s*"Google Sans"/);
  assert.match(css, /\.copy \[lang="en"\]\s*\{\s*font-family:\s*var\(--latin\), "HarmonyOS Sans"/);
});
