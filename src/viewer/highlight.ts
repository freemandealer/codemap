import { common, createLowlight } from 'lowlight';

const highlighter = createLowlight(common);
type Tokens = ReturnType<typeof highlighter.highlight>['children'];

function appendTokens(parent: HTMLElement, tokens: Tokens) {
  for (const token of tokens) {
    if (token.type === 'text') {
      parent.append(token.value);
    } else if (token.type === 'element') {
      const span = document.createElement('span');
      const classes = token.properties.className;
      if (Array.isArray(classes)) span.className = classes.join(' ');
      appendTokens(span, token.children);
      parent.append(span);
    }
  }
}

export function highlightCode(language: string, source: string): HTMLElement {
  const code = document.createElement('code');
  const name = language.trim();
  if (highlighter.registered(name)) {
    try {
      appendTokens(code, highlighter.highlight(name, source).children);
      if (code.textContent === source) return code;
    } catch {
      // A grammar can fail on a partial excerpt. Always keep the verified source readable.
    }
  }
  code.textContent = source;
  return code;
}
