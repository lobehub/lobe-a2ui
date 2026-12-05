import type { ReactNode } from 'react';

import { styles } from './shared';

/**
 * Inline Markdown for one line of text: `code`, **bold**, ~~strike~~ and [text](https://…).
 * Anything else stays exactly as written, so a filename with an underscore or a price with an
 * asterisk is never reformatted, and a link that is not https stays plain text.
 */
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\[[^\]\n]+\]\(https:\/\/[^\s)]+\))/g;
const LINK = /^\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)$/;

/**
 * A single-line text slot (a table cell, a list row, a label, a caption) as React nodes. The
 * catalog keeps these props as strings, so an Agent that writes Markdown in one of them still
 * gets a link, a code span or emphasis instead of the raw punctuation.
 */
export const inline = (text: string): ReactNode[] => {
  let at = 0;
  return text.split(INLINE).map((part) => {
    // Keyed by where the part starts in the text: stable, and unique even when parts repeat.
    const key = at;
    at += part.length;
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`'))
      return (
        <code className={styles.code} key={key}>
          {part.slice(1, -1)}
        </code>
      );
    const link = LINK.exec(part);
    if (link)
      return (
        <a
          className={styles.link}
          href={link[2]}
          key={key}
          rel="noopener noreferrer"
          target="_blank"
        >
          {link[1]}
        </a>
      );
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**'))
      return (
        <strong key={key} style={{ fontWeight: 600 }}>
          {part.slice(2, -2)}
        </strong>
      );
    if (part.length > 4 && part.startsWith('~~') && part.endsWith('~~'))
      return <del key={key}>{part.slice(2, -2)}</del>;
    return part;
  });
};
