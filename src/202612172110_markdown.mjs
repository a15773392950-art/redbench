import MarkdownIt from 'markdown-it';
import { typography } from './202612172110_typography.mjs';

const md = new MarkdownIt({ html: false, breaks: true, linkify: true }).use(typography);
export const escapeHtml = md.utils.escapeHtml;

// Pair == with Markdown's own delimiter stack so code, escapes and links keep
// their normal meaning. Labels can end in punctuation or a space, as in ==Award: ==.
const equals = '='.charCodeAt(0);
md.inline.ruler.before('emphasis', 'accent', (state, silent) => {
  const { src, pos } = state;
  if (silent || !src.startsWith('==', pos)) return false;
  const { length } = state.scanDelims(pos, true);
  // Four equals can close one span and open the next, as in ==甲====乙==.
  if (length !== 2 && length !== 4) {
    state.pending += src.slice(pos, pos + length);
    state.pos += length;
    return true;
  }
  while (state.pos < pos + length) {
    const before = src[state.pos - 1], after = src[state.pos + 2];
    state.push('text', '', 0).content = '==';
    state.delimiters.push({
      marker: equals, length: 0, token: state.tokens.length - 1, end: -1,
      open: after !== '\n' && !(/\s/.test(before) && /\s/.test(after)),
      close: before !== '\n'
    });
    state.pos += 2;
  }
  return true;
});

md.inline.ruler2.after('balance_pairs', 'accent', state => {
  function markPairs(delimiters) {
    for (const opener of delimiters) {
      if (opener.marker !== equals || opener.end < 0) continue;
      const closer = delimiters[opener.end];
      state.tokens[opener.token] = new state.Token('mark_open', 'mark', 1);
      state.tokens[closer.token] = new state.Token('mark_close', 'mark', -1);
    }
  }
  markPairs(state.delimiters);
  for (const meta of state.tokens_meta) {
    if (meta?.delimiters) markPairs(meta.delimiters);
  }
});

export function renderCopy(item) {
  const env = {};
  const tokens = md.parse(item.markdown, env);
  const summary = tokens.find(token => token.type === 'inline' && token.content.length > 45);
  item.description = summary?.children.map(token => token.tag === 'br' ? ' ' : token.content).join('').slice(0, 140);

  // Extract the actual emphasized characters, including links inside **…**.
  let depth = 0;
  item.strong = '';
  for (const block of tokens) {
    for (const token of block.children ?? []) {
      if (token.tag === 'strong') depth += token.nesting;
      else if (depth) item.strong += token.content;
    }
  }
  item.copy = md.renderer.render(tokens, md.options, env);
}
