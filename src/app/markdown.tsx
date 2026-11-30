/**
 * Obituario – a tiny, safe renderer for the migration-plan Markdown.
 *
 * Supports exactly what generateMigrationPlan emits: "### " headings, "> "
 * quotes, paragraphs, `code`, **bold**, [text](https://…) and <https://…>.
 * Output is built from React elements, never from HTML strings, so text such
 * as "<script>" is always displayed literally. Only http(s) links are made
 * into anchors; anything else stays plain text.
 */

import { Fragment, type ReactNode } from 'react';

export type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'paragraph'; text: string };

/**
 * Splits plan Markdown into blocks. A heading line is its own block; runs of
 * "> " lines form a quote; other consecutive lines form a paragraph. A quote
 * that directly follows a paragraph line (no blank line) is still a quote.
 */
export function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let run: { kind: 'quote' | 'paragraph'; lines: string[] } | null = null;
  const flush = () => {
    if (run !== null) blocks.push({ kind: run.kind, text: run.lines.join(' ') });
    run = null;
  };
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') {
      flush();
    } else if (line.startsWith('### ')) {
      flush();
      blocks.push({ kind: 'heading', text: line.slice(4) });
    } else {
      const kind = line.startsWith('>') ? 'quote' : 'paragraph';
      const text = kind === 'quote' ? line.replace(/^>\s?/, '') : line;
      if (run === null || run.kind !== kind) {
        flush();
        run = { kind, lines: [] };
      }
      run.lines.push(text);
    }
  }
  flush();
  return blocks;
}

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|<(https?:\/\/[^>\s]+)>/g;

/** Renders inline Markdown to React nodes. */
export function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const [whole, code, bold, linkText, linkHref, bareHref] = match;
    if (code !== undefined) nodes.push(<code key={key++}>{code.slice(1, -1)}</code>);
    else if (bold !== undefined) nodes.push(<strong key={key++}>{bold.slice(2, -2)}</strong>);
    else if (linkText !== undefined && linkHref !== undefined) {
      nodes.push(<a key={key++} href={linkHref} rel="noopener noreferrer" target="_blank">{linkText}</a>);
    } else if (bareHref !== undefined) {
      nodes.push(<a key={key++} href={bareHref} rel="noopener noreferrer" target="_blank">{bareHref}</a>);
    } else {
      nodes.push(whole);
    }
    last = index + whole.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function PlanMarkdown({ markdown }: { markdown: string }) {
  return (
    <>
      {parseBlocks(markdown).map((block, index) => {
        const content = <Fragment>{renderInline(block.text)}</Fragment>;
        if (block.kind === 'heading') return <h3 key={index}>{content}</h3>;
        if (block.kind === 'quote') return <blockquote key={index}><p>{content}</p></blockquote>;
        return <p key={index}>{content}</p>;
      })}
    </>
  );
}
