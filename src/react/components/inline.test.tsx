/**
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { inline } from './inline';

afterEach(cleanup);

const draw = (text: string) => {
  const { container } = render(<div>{inline(text)}</div>);
  return container;
};

describe('inline', () => {
  it('draws a code span', () => {
    const container = draw('Run `npm i` first');
    expect(container.querySelector('code')?.textContent).toBe('npm i');
    expect(container.textContent).toBe('Run npm i first');
  });

  it('draws bold and strike', () => {
    const container = draw('**Merged** and ~~dropped~~');
    expect(container.querySelector('strong')?.textContent).toBe('Merged');
    expect(container.querySelector('del')?.textContent).toBe('dropped');
  });

  it('draws an https link in a new tab', () => {
    const container = draw('[lobot#453](https://github.com/lobehub/lobehub/pull/453) merged');
    const anchor = container.querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://github.com/lobehub/lobehub/pull/453');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('lobot#453')).toBeTruthy();
  });

  it('keeps a link that is not https as written', () => {
    const container = draw('[click](javascript:alert(1))');
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('[click](javascript:alert(1))');
  });

  it('leaves underscores, asterisks and prices alone', () => {
    for (const text of ['a_b.ts', '1*2', '¥1,299', '2 > 1', 'PR #453'])
      expect(draw(text).textContent).toBe(text);
  });

  it('renders an empty string as nothing', () => {
    expect(draw('').textContent).toBe('');
  });
});
