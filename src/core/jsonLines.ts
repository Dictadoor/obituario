/**
 * Obituario – line numbers for keys in JSON text.
 *
 * JSON.parse loses positions, and a text search for `"php"` cannot tell
 * composer.json's require.php from config.platform.php. This walks the text
 * once, tracking the key path, and returns the 1-based line of the key at
 * `path`. Pure; assumes the text already parsed as JSON.
 */

interface Frame {
  object: boolean;
  key: string | null;
}

export function jsonKeyLine(text: string, path: readonly string[]): number | null {
  const stack: Frame[] = [];
  let line = 1;
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      line++;
    } else if (ch === '"') {
      const startLine = line;
      let value = '';
      let j = i + 1;
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\') {
          value += text[j + 1] ?? '';
          j += 2;
          continue;
        }
        value += text[j];
        j++;
      }
      i = j;
      const top = stack[stack.length - 1];
      if (top !== undefined && top.object && expectKey) {
        top.key = value;
        expectKey = false;
        if (stack.length === path.length && stack.every((frame, k) => frame.key === path[k])) return startLine;
      }
    } else if (ch === '{') {
      stack.push({ object: true, key: null });
      expectKey = true;
    } else if (ch === '[') {
      stack.push({ object: false, key: null });
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    } else if (ch === ',') {
      expectKey = stack[stack.length - 1]?.object === true;
    }
  }
  return null;
}
