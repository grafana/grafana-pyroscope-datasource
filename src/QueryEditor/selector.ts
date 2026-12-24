// Split on matcher boundaries, not on commas or braces inside quoted strings.
function* matchers(text: string) {
  const open = text.indexOf('{');
  if (open < 0) {
    return;
  }
  let start = open + 1;
  let quoted = false;
  for (let i = start; i <= text.length; i++) {
    const char = text[i];
    if (i === text.length || (!quoted && (char === ',' || char === '}'))) {
      yield { start, end: i, text: text.slice(start, i) };
      if (char === '}') {
        return;
      }
      start = i + 1;
    } else if (quoted && char === '\\') {
      if (i + 1 < text.length) {
        i++;
      }
    } else if (char === '"') {
      quoted = !quoted;
    }
  }
}

const matcherPrefix = /^\s*("(?:\\.|[^"\\])*"|[a-zA-Z_][a-zA-Z0-9_]*)\s*(=~|!~|!=|=)\s*/;
const quotedString = /^"(?:\\.|[^"\\])*"$/;

function unquote(name: string) {
  return name.startsWith('"') ? name.slice(1, -1).replace(/\\(.)/g, '$1') : name;
}

export function* completeMatchers(input: string, labelToRemove: string) {
  for (const matcher of matchers(input)) {
    const prefix = matcher.text.match(matcherPrefix);
    if (!prefix || unquote(prefix[1]) === labelToRemove) {
      continue;
    }
    const value = matcher.text.slice(prefix[0].length).trimEnd();
    if (quotedString.test(value)) {
      yield `${prefix[1]}${prefix[2]}${value}`;
    }
  }
}

// Work in selector source offsets: a regex escape is itself escaped in the quoted string.
// Only replace a plain alternative, never a pattern such as `api.*` or `[a|b]`.
function regexAlternative(text: string, start: number, end: number, offset: number) {
  let simple = true;
  let inClass = false;
  for (let i = start; i < end; i++) {
    const char = text[i];
    if (char === '\\') {
      if (text[i + 1] === '\\') {
        const escaped = text[i + 2];
        // Don't try to interpret RE2 quoted blocks or incomplete escapes.
        if (!escaped || escaped === 'Q') {
          return;
        }
        if (/\w/.test(escaped)) {
          simple = false;
        }
        i += escaped === '\\' ? 3 : 2;
      } else {
        i++;
      }
    } else if (inClass) {
      inClass = char !== ']';
    } else if (char === '[') {
      inClass = true;
      simple = false;
    } else if (char === '|' || char === '(' || char === ')') {
      if (offset <= i) {
        return simple && char !== '(' ? { start, end: i } : undefined;
      }
      start = i + 1;
      simple = char !== ')';
    } else if ('^$*+?{}'.includes(char)) {
      simple = false;
    }
  }
  return simple ? { start, end } : undefined;
}

export function completionContext(text: string, offset: number) {
  if (!text) {
    return { start: 0, end: 0, quoted: false, label: undefined, regex: false };
  }
  for (const matcher of matchers(text)) {
    if (offset < matcher.start || offset > matcher.end) {
      continue;
    }
    const prefix = matcher.text.match(matcherPrefix);
    const value = prefix && offset >= matcher.start + prefix[0].length;
    const start = matcher.start + (value ? prefix[0].length : matcher.text.search(/\S|$/));
    const token = text.slice(start, matcher.end);
    const quoted = token.startsWith('"');
    // Keep existing quotes, including Monaco's auto-inserted closing quote.
    const contentStart = start + Number(quoted);
    const content = quoted ? token.slice(1).match(/^(?:\\.|[^"\\])*/)?.[0] : token.match(/^[^\s=!~"]*/)?.[0];
    const end = contentStart + (content?.length ?? 0);
    if (offset < contentStart || offset > end) {
      return;
    }
    const regex = !!value && prefix[2].endsWith('~');
    const range = regex && quoted ? regexAlternative(text, contentStart, end, offset) : { start: contentStart, end };
    if (!range) {
      return;
    }
    return { ...range, quoted, label: value ? unquote(prefix[1]) : undefined, regex };
  }
  return;
}
