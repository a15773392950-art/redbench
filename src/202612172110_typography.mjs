function language(text) {
  // A quoted title can be much longer than the surrounding sentence.
  const frame = text.replace(/[“"＂].*?[”"＂]|‘.*?’/gu, '');
  const prose = /[\p{Script=Han}\p{Script=Latin}]/u.test(frame) ? frame : text;
  const han = prose.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = prose.match(/\p{Script=Latin}+/gu)?.length ?? 0;
  return han && han >= words ? 'zh-CN' : 'en';
}

// Keep punctuation in the surrounding language. Apostrophes within a word
// and the ring in Award360˚ belong to the Latin run.
const latin = /([\p{Script=Latin}\d]+(?:[ ’'-][\p{Script=Latin}\d]+)*˚?)/gu;
const chinese = /(\p{Script=Han}+)/gu;

function renderText(tokens, i, escape) {
  const { content, meta } = tokens[i];
  if (!meta) return escape(content);
  const zh = meta.lang === 'zh-CN';
  const other = zh ? 'en' : 'zh-CN';
  const html = content.split(zh ? latin : chinese).map((text, index) =>
    index % 2 ? `<span lang="${other}">${escape(text)}</span>` : escape(text)
  ).join('');
  return meta.lang === meta.paragraph ? html : `<span lang="${meta.lang}">${html}</span>`;
}

const wide = { ',': '，', '.': '。', ':': '：', ';': '；', '!': '！', '?': '？', '(': '（', ')': '）' };
const narrow = Object.fromEntries(Object.entries(wide).map(([a, b]) => [b, a]));

function typeset(block, opening) {
  const lines = [''];
  for (const token of block.children) {
    if (token.type === 'softbreak' || token.type === 'hardbreak') lines.push('');
    if (token.type === 'text') lines[lines.length - 1] += token.content;
  }
  const paragraph = language(lines.join(' '));
  opening.attrSet('lang', paragraph);
  // A bilingual heading can share a Markdown paragraph across a line break.
  const languages = lines.map(line => {
    if (/\p{Script=Han}/u.test(line) && /\p{Script=Latin}/u.test(line)) return paragraph;
    return language(line);
  });
  let line = 0, linked = false, doubles = 0, singles = 0;
  for (const token of block.children) {
    if (token.type === 'softbreak' || token.type === 'hardbreak') line++;
    if (token.type === 'link_open') linked = token.markup === 'linkify' || token.markup === 'autolink';
    if (token.type === 'link_close') linked = false;
    if (token.type !== 'text' || linked) continue;
    const lang = languages[line];
    token.meta = { lang, paragraph };
    if (lang === 'zh-CN') {
      // Han text need not have spaces around quotes. Pair them across emphasis
      // tokens before Markdown applies its whitespace-based English rules.
      token.content = token.content
        .replace(/["＂]/gu, () => doubles++ % 2 ? '”' : '“')
        .replace(/(?<=\p{Script=Latin})['＇](?=\p{Script=Latin})/gu, '’')
        .replace(/['＇]/gu, () => singles++ % 2 ? '’' : '‘')
        .replace(/(?<=\d)[.,:](?=\d)|(?<=[a-z])\.(?=[a-z])|([,.!:;?()]) */gi,
          (match, mark) => mark ? wide[mark] : match);
    } else {
      token.content = token.content
        .replace(/＂/gu, '"').replace(/＇/gu, "'")
        .replace(/[，。：；！？](?=[\p{L}\d])/gu, c => narrow[c] + ' ')
        .replace(/[，。：；！？（）]/gu, c => narrow[c]);
    }
  }
}

export function typography(md) {
  md.set({ typographer: true }).disable('replacements');
  md.renderer.rules.text = (tokens, i) => renderText(tokens, i, md.utils.escapeHtml);
  md.core.ruler.before('smartquotes', 'paragraph_language', ({ tokens }) => {
    for (const [i, block] of tokens.entries()) {
      if (block.type === 'inline' && tokens[i - 1]?.nesting === 1) typeset(block, tokens[i - 1]);
    }
  });
}
