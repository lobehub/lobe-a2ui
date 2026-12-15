/**
 * @vitest-environment happy-dom
 */
import { ConfigProvider } from '@lobehub/ui';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LUCIDE_NAMES } from '../icons';
import { loadExamples } from '../prompt';
import { validateSurface } from '../validate';
import { A2uiIcon } from './components';
import { a2ui } from './components/a2ui';
import { A2uiHostProvider, resolveA2uiLocale } from './host';
import { LUCIDE_ICONS } from './icons/lucide';
import { HostedSurface, SurfaceList, SurfaceView } from './SurfaceView';

afterEach(cleanup);

// lobe-ui buttons animate through the app's motion component.
const wrapper = ({ children }: { children: ReactNode }) => (
  <ConfigProvider motion={motion}>{children}</ConfigProvider>
);

const record = () => {
  const result = validateSurface([
    {
      updateComponents: {
        components: [
          { child: 'col', component: 'Card', id: 'root' },
          { children: ['head', 'metrics', 'go'], component: 'Column', id: 'col' },
          { children: ['title', 'tag'], component: 'Row', id: 'head' },
          { component: 'Text', id: 'title', text: 'Offsite' },
          { component: 'Badge', id: 'tag', label: 'Best match' },
          { component: 'StatGroup', id: 'metrics', items: { '@path': '/metrics' } },
          {
            action: { event: { context: { people: { '@path': '/people' } }, name: 'book' } },
            child: 'goLabel',
            component: 'Button',
            id: 'go',
            variant: 'primary',
          },
          { component: 'Text', id: 'goLabel', text: 'Book it' },
        ],
        surfaceId: 'plan',
      },
      version: '1.0',
    },
    {
      updateDataModel: {
        path: '/',
        surfaceId: 'plan',
        value: { metrics: [{ label: 'Per person', value: '¥440' }], people: 18 },
      },
      version: '1.0',
    },
  ]);
  if (!result.ok) throw new Error(result.errors.join());
  return result.record;
};

describe('SurfaceView', () => {
  it('draws the card with lobe-ui and sends a button action with its bound data', async () => {
    const onAction = vi.fn();
    render(<SurfaceView record={record()} onAction={onAction} />, { wrapper });

    expect(await screen.findByText('Offsite')).toBeTruthy();
    expect(screen.getByText('Best match')).toBeTruthy();
    expect(screen.getByText('¥440')).toBeTruthy();
    // The surface stands on its floor.
    expect(document.querySelector('[data-a2ui="floor"]')).toBeTruthy();

    fireEvent.click(screen.getByText('Book it'));
    await vi.waitFor(() =>
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining({ context: { people: 18 }, name: 'book', surfaceId: 'plan' }),
      ),
    );
  });

  it('falls back to the card text when the record cannot be replayed', () => {
    render(
      <SurfaceView
        record={{ ...record(), fallback: 'Offsite · ¥440', operations: [{ bogus: true }] }}
      />,
      { wrapper },
    );
    expect(screen.getByText('Offsite · ¥440')).toBeTruthy();
  });
});

describe('floor', () => {
  it.each([
    ['one card', 'user-profile', false],
    ['one panel under a heading', 'model-comparison', false],
    ['text only', 'scaffold-simple-text', false],
    ['several panels', 'service-health', true],
    ['panels in a grid', 'vendor-comparison', true],
  ])('draws the dot grid only under several panels: %s', async (_, id, dotted) => {
    const result = validateSurface(loadExamples(undefined, [id])[0].messages);
    if (!result.ok) throw new Error(result.errors.join());
    const { container } = render(<SurfaceView record={result.record} />, { wrapper });
    await vi.waitFor(() => expect(container.querySelector('[data-a2ui="floor"]')).toBeTruthy());
    const floor = container.querySelector('[data-a2ui="floor"]')!;
    // cx merges the two styles into one class, so compare with the plain floor's.
    expect(floor.className !== a2ui.floor).toBe(dotted);
  });
});

describe('presentation', () => {
  const asked = (presentation?: 'full' | 'inline') => {
    const result = validateSurface([
      {
        createSurface: {
          catalogId: 'x',
          ...(presentation && { presentation }),
          surfaceId: 'room',
        },
        version: '1.0',
      },
      {
        updateComponents: {
          components: [{ component: 'Text', id: 'root', text: 'Room' }],
          surfaceId: 'room',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    return result.record;
  };

  const shown = async (record: ReturnType<typeof asked>) => {
    const { container } = render(<SurfaceView record={record} />, { wrapper });
    await vi.waitFor(() => expect(screen.findByText('Room')).toBeTruthy());
    return container
      .querySelector('[data-a2ui-presentation]')
      ?.getAttribute('data-a2ui-presentation');
  };

  it('draws in the reading column when the surface did not ask for more room', async () => {
    expect(await shown(asked())).toBe('inline');
  });

  it('draws across the content area when the surface asked for it', async () => {
    expect(await shown(asked('full'))).toBe('full');
  });
});

describe('every component', () => {
  const examples = loadExamples(['basic']).map(
    (example) => [example.id, example.messages] as const,
  );

  it.each(examples)('draws the official example %s', async (_, messages) => {
    const result = validateSurface(messages);
    if (!result.ok) throw new Error(result.errors.join());
    const { container } = render(<SurfaceView record={result.record} />, { wrapper });
    // Replayed, not the text fallback.
    await vi.waitFor(() => expect(container.querySelector('[data-a2ui="floor"]')).toBeTruthy());
    expect(container.textContent?.length).toBeGreaterThan(0);
  });

  it.each(loadExamples(['lobehub']).map((example) => [example.id, example.messages] as const))(
    'draws the LobeHub example %s',
    async (id, messages) => {
      const result = validateSurface(messages);
      if (!result.ok) throw new Error(result.errors.join());
      const { container } = render(<SurfaceView record={result.record} />, { wrapper });
      await vi.waitFor(() => expect(container.querySelector('[data-a2ui="floor"]')).toBeTruthy());
      if (id === 'plan-comparison') {
        expect(await screen.findByText('Pro fits a 14-person team best')).toBeTruthy();
        expect(screen.getByText('$19')).toBeTruthy();
      }
      if (id === 'kpi-dashboard') {
        // Heading, formatted table cells and a badge column.
        expect(await screen.findByText('Revenue grew 11% on EMEA renewals')).toBeTruthy();
        expect(screen.getByText('$12,400')).toBeTruthy();
        expect(screen.getByText('-3.5%')).toBeTruthy();
        expect(screen.getByText('Overdue')).toBeTruthy();
      }
      if (id === 'vendor-comparison') {
        expect(await screen.findByText('Error tracking for a 14-person team')).toBeTruthy();
        expect(screen.getByRole('link', { name: /Beacon pricing/ }).getAttribute('href')).toBe(
          'https://example.com/pricing/beacon',
        );
      }
      if (id === 'trip-day') {
        expect(await screen.findByText('teamLab Planets')).toBeTruthy();
        expect(screen.getByText('Hotel')).toBeTruthy();
      }
    },
  );

  it('draws icons from the bundled Lucide set, with no network request', async () => {
    const { container } = render(
      <>
        <A2uiIcon name="home" />
        <A2uiIcon name="lucide:trending-up" />
        <A2uiIcon name="lucide:TrendingUp" />
        <A2uiIcon name="simple:github" />
        <A2uiIcon name="lucide:no-such-icon" />
      </>,
      { wrapper },
    );
    await waitFor(() => expect(container.querySelectorAll('svg[role="img"]')).toHaveLength(3));
    const icons = [...container.querySelectorAll('svg[role="img"]')];
    // Basic and lucide names draw inline SVG; brand and unknown names draw nothing at all.
    expect(icons.map((icon) => icon.getAttribute('aria-label'))).toEqual([
      'home',
      'lucide:trending-up',
      'lucide:TrendingUp',
    ]);
    expect(container.querySelector('img, [style*="mask"]')).toBeNull();
  });

  it('bundles every Lucide name the validator accepts', () => {
    expect(Object.keys(LUCIDE_ICONS).sort()).toEqual(LUCIDE_NAMES.split(' ').sort());
  });
});

describe('text safety', () => {
  it('does not render HTML an Agent writes into text', async () => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [
            {
              component: 'Text',
              id: 'root',
              text: 'Hi <img src=x onerror="alert(1)"><script>alert(2)</script>',
            },
          ],
          surfaceId: 's',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    const { container } = render(<SurfaceView record={result.record} />, { wrapper });
    await vi.waitFor(() => expect(container.textContent).toContain('Hi'));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });
});

describe('clicking through', () => {
  const open = (url: string) => ({ functionCall: { args: { url }, call: 'openUrl' } });
  const linked = () => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [
            { child: 'grid', component: 'Card', id: 'root' },
            { children: ['pr', 'note'], component: 'Grid', id: 'grid' },
            {
              action: open('https://github.com/o/r/pull/1'),
              child: 'prBody',
              component: 'Card',
              id: 'pr',
            },
            { children: ['prTitle', 'prLink'], component: 'Column', id: 'prBody' },
            { component: 'Text', id: 'prTitle', text: 'PR #1' },
            {
              component: 'Text',
              id: 'prLink',
              text: 'on [the branch](https://github.com/o/r/tree/b) since `11-20`',
              variant: 'caption',
            },
            { child: 'noteBody', component: 'Card', id: 'note' },
            { component: 'Text', id: 'noteBody', text: 'Plain tile' },
          ],
          surfaceId: 'links',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    return result.record;
  };

  it('opens a Card with an action from a click or the keyboard, and only that card', async () => {
    const opened = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    render(<SurfaceView record={linked()} />, { wrapper });
    const card = await screen.findByRole('button');
    fireEvent.click(screen.getByText('PR #1'));
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(opened.mock.calls.map(([url]) => url)).toEqual([
      'https://github.com/o/r/pull/1',
      'https://github.com/o/r/pull/1',
    ]);
    // A card without an action stays a plain tile.
    expect(screen.getAllByRole('button')).toHaveLength(1);
    opened.mockRestore();
  });

  it('draws https links in captions, which open on their own and not the card', async () => {
    const opened = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    render(<SurfaceView record={linked()} />, { wrapper });
    const link = await screen.findByRole('link', { name: 'the branch' });
    expect(link.getAttribute('href')).toBe('https://github.com/o/r/tree/b');
    expect(link.getAttribute('target')).toBe('_blank');
    fireEvent.click(link);
    expect(opened).not.toHaveBeenCalled();
    opened.mockRestore();
  });

  it('rejects a Card action that opens a non-https url', () => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [
            { action: open('http://x.com'), child: 't', component: 'Card', id: 'root' },
            { component: 'Text', id: 't', text: 'x' },
          ],
          surfaceId: 'bad',
        },
        version: '1.0',
      },
    ]);
    expect(!result.ok && result.errors).toContain('Card root: openUrl needs an https url');
  });
});

describe('host', () => {
  const form = () => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [
            { children: ['table', 'pick', 'go'], component: 'Column', id: 'root' },
            { columns: [{ key: 'a', label: 'A' }], component: 'DataTable', id: 'table', rows: [] },
            {
              component: 'ChoicePicker',
              filterable: true,
              id: 'pick',
              options: [{ label: 'One', value: '1' }],
              value: { '@path': '/pick' },
            },
            { action: { event: { name: 'ok' } }, child: 'goL', component: 'Button', id: 'go' },
            { component: 'Text', id: 'goL', text: 'Approve now' },
          ],
          surfaceId: 'todo',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    return result.record;
  };

  it('shows the package-owned chrome in the host locale, with overrides', async () => {
    const { unmount } = render(
      <A2uiHostProvider value={{ canAct: false, locale: 'zh-TW', sendAction: vi.fn() }}>
        <SurfaceList surfaces={[form()]} />
      </A2uiHostProvider>,
      { wrapper },
    );
    expect(await screen.findByPlaceholderText('筛选')).toBeTruthy();
    unmount();
    render(
      <A2uiHostProvider
        value={{ canAct: false, labels: { filter: 'Search' }, sendAction: vi.fn() }}
      >
        <SurfaceList surfaces={[form()]} />
      </A2uiHostProvider>,
      { wrapper },
    );
    expect(await screen.findByPlaceholderText('Search')).toBeTruthy();
  });

  it('sends actions through the host and turns the surface read-only once accepted', async () => {
    const sendAction = vi.fn(async (_action: unknown) => true);
    const { container } = render(
      <A2uiHostProvider value={{ canAct: true, sendAction }}>
        <SurfaceList surfaces={[form()]} />
      </A2uiHostProvider>,
      { wrapper },
    );
    fireEvent.click(await screen.findByText('Approve now'));
    await vi.waitFor(() => expect(sendAction).toHaveBeenCalledTimes(1));
    expect(sendAction.mock.calls[0][0]).toMatchObject({ name: 'ok', sourceComponentId: 'go' });
    await vi.waitFor(() => expect(container.querySelector('[aria-disabled="true"]')).toBeTruthy());
    fireEvent.click(screen.getByText('Approve now'));
    expect(sendAction).toHaveBeenCalledTimes(1);
  });

  it('sends one action when a button is clicked twice before the host answers', async () => {
    let accept: (value: boolean) => void = () => {};
    const sendAction = vi.fn(() => new Promise<boolean>((resolve) => (accept = resolve)));
    render(
      <A2uiHostProvider value={{ canAct: true, sendAction }}>
        <SurfaceList surfaces={[form()]} />
      </A2uiHostProvider>,
      { wrapper },
    );
    const button = await screen.findByText('Approve now');
    fireEvent.click(button);
    fireEvent.click(button);
    await vi.waitFor(() => expect(sendAction).toHaveBeenCalledTimes(1));
    accept(true);
    fireEvent.click(button);
    expect(sendAction).toHaveBeenCalledTimes(1);
  });

  it('starts read-only when the stored record says it was submitted', async () => {
    const { container } = render(
      <A2uiHostProvider value={{ canAct: true, sendAction: vi.fn(async () => true) }}>
        <SurfaceList surfaces={[{ ...form(), state: { status: 'submitted' } }]} />
      </A2uiHostProvider>,
      { wrapper },
    );
    await vi.waitFor(() => expect(container.querySelector('[aria-disabled="true"]')).toBeTruthy());
  });
});

describe('DataTable link cells', () => {
  const branches = (rows: Record<string, unknown>[]) => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [
            {
              columns: [
                { format: 'link', key: 'pr', label: 'PR' },
                { format: 'badge', key: 'state', label: 'State' },
                { format: 'number', key: 'files', label: 'Files' },
              ],
              component: 'DataTable',
              id: 'root',
              rows,
              title: 'Branches',
            },
          ],
          surfaceId: 'branches',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    return result.record;
  };

  const pr = (number: number) => ({
    href: `https://github.com/lobehub/lobehub/pull/${number}`,
    text: `#${number}`,
  });

  it('draws a { text, href } cell as a link in a new tab, next to the other formats', async () => {
    render(
      <SurfaceView
        record={branches([
          { files: 1200, pr: pr(300), state: 'active' },
          { files: 8, pr: { href: 'https://github.com/lobehub/lobehub/pull/287', text: '#287' } },
        ])}
      />,
      { wrapper },
    );

    const link = await screen.findByRole('link', { name: '#300' });
    expect(link.getAttribute('href')).toBe('https://github.com/lobehub/lobehub/pull/300');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // A badge column and a number column read as before beside the link column.
    expect(screen.getByText('active')).toBeTruthy();
    expect(screen.getByText('1,200')).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('draws a cell without an https target as plain text', async () => {
    render(
      <SurfaceView
        record={branches([
          { pr: '#287' },
          { pr: { href: 'http://github.com/lobehub/lobehub/pull/286', text: '#286' } },
          { pr: { text: '#285' } },
          { state: 'draft' },
        ])}
      />,
      { wrapper },
    );

    expect(await screen.findByText('#287')).toBeTruthy();
    expect(screen.getByText('#286')).toBeTruthy();
    expect(screen.getByText('#285')).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('draws Markdown links written in a link cell', async () => {
    const { container } = render(
      <SurfaceView
        record={branches([
          {
            pr: '[#21761](https://github.com/lobehub/lobehub/issues/21761) [#18800](https://github.com/lobehub/lobehub/issues/18800)',
          },
        ])}
      />,
      { wrapper },
    );

    const first = await screen.findByRole('link', { name: '#21761' });
    expect(first.getAttribute('href')).toBe('https://github.com/lobehub/lobehub/issues/21761');
    expect(screen.getByRole('link', { name: '#18800' })).toBeTruthy();
    expect(container.querySelector('tbody')?.textContent).not.toContain('](');
  });

  it('sorts a link column by the text it shows', async () => {
    const { container } = render(
      <SurfaceView record={branches([{ pr: pr(300) }, { pr: pr(99) }])} />,
      { wrapper },
    );
    await screen.findByText('#300');
    fireEvent.click(screen.getByText('PR'));
    await vi.waitFor(() => {
      const shown = [...container.querySelectorAll('tbody a')].map((a) => a.textContent);
      expect(shown).toEqual(['#99', '#300']);
    });
  });
});

describe('DataTable inline markdown cells', () => {
  const table = () => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [
            {
              columns: [
                { key: 'pr', label: 'PR' },
                { key: 'title', label: 'Title' },
              ],
              component: 'DataTable',
              id: 'root',
              rows: [
                {
                  pr: '[lobot#453](https://github.com/lobehub/lobehub/pull/453)',
                  title: 'Fix **tool timer** with `createdAt`',
                },
              ],
            },
          ],
          surfaceId: 'table',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    return result.record;
  };

  it('draws markdown written in a plain cell as inline text', async () => {
    const { container } = render(<SurfaceView record={table()} />, { wrapper });

    const cell = await screen.findByRole('link', { name: 'lobot#453' });
    expect(cell.getAttribute('href')).toBe('https://github.com/lobehub/lobehub/pull/453');
    expect(container.querySelector('tbody strong')?.textContent).toBe('tool timer');
    expect(container.querySelector('tbody code')?.textContent).toBe('createdAt');
  });
});

describe('List rows', () => {
  const list = (items: string[]) => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [{ component: 'List', id: 'root', items, marker: 'number' }],
          surfaceId: 'points',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    return result.record;
  };

  it('draws markdown written in a plain string row as inline text', async () => {
    const { container } = render(
      <SurfaceView
        record={list([
          '[#25112](https://github.com/lobehub/lobehub/pull/25112) gives a fix',
          'Run `plugin republish` per listing',
        ])}
      />,
      { wrapper },
    );

    const link = await screen.findByRole('link', { name: '#25112' });
    expect(link.getAttribute('href')).toBe('https://github.com/lobehub/lobehub/pull/25112');
    expect(container.querySelector('code')?.textContent).toBe('plugin republish');
    // Nothing of the punctuation reaches the reader.
    expect(container.textContent).not.toContain('](https://');
    expect(container.textContent).not.toContain('`');
  });

  it('keeps a plain string row without markdown as written', async () => {
    const { container } = render(<SurfaceView record={list(['a_b.ts and PR #453'])} />, {
      wrapper,
    });

    expect(await screen.findByText('a_b.ts and PR #453')).toBeTruthy();
    expect(container.querySelector('a')).toBeNull();
  });
});

describe('locale', () => {
  it('resolves language tags to built-in labels', () => {
    expect(resolveA2uiLocale('zh-CN')).toBe('zh-CN');
    expect(resolveA2uiLocale('zh_HK')).toBe('zh-CN');
    expect(resolveA2uiLocale('fr-FR')).toBe('en-US');
    expect(resolveA2uiLocale(undefined)).toBe('en-US');
  });
});

describe('incremental dataModel updates', () => {
  const skeletonRecord = () => {
    const result = validateSurface([
      {
        updateComponents: {
          components: [
            { children: ['head', 'kpi'], component: 'Column', id: 'root' },
            { component: 'Heading', id: 'head', text: { '@path': '/title' } },
            { component: 'Stat', id: 'kpi', label: 'Open PRs', value: { '@path': '/count' } },
          ],
          surfaceId: 'live_metrics',
        },
        version: '1.0',
      },
    ]);
    if (!result.ok) throw new Error(result.errors.join());
    return result.record;
  };

  it('renders initial dataModel and updates in place without remounting the floor', async () => {
    const record = skeletonRecord();
    const { container, rerender } = render(
      <SurfaceView dataModel={{ count: '12', title: 'Weekly PRs' }} record={record} />,
      { wrapper },
    );

    expect(await screen.findByText('Weekly PRs')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    const floorBefore = container.querySelector('[data-a2ui="floor"]');

    rerender(<SurfaceView dataModel={{ count: '19', title: 'Weekly PRs (Updated)' }} record={record} />);

    expect(await screen.findByText('Weekly PRs (Updated)')).toBeTruthy();
    expect(screen.getByText('19')).toBeTruthy();
    expect(container.querySelector('[data-a2ui="floor"]')).toBe(floorBefore);
  });

  it('forwards dataModel through HostedSurface', async () => {
    const record = skeletonRecord();
    const { rerender } = render(
      <HostedSurface dataModel={{ count: '5', title: 'Hosted Live' }} record={record} />,
      { wrapper },
    );

    expect(await screen.findByText('Hosted Live')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();

    rerender(<HostedSurface dataModel={{ count: '8', title: 'Hosted Live' }} record={record} />);
    expect(await screen.findByText('8')).toBeTruthy();
  });
});
