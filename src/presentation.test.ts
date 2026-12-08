import { describe, expect, it } from 'vitest';

import {
  A2UI_DEFAULT_PRESENTATION,
  isA2uiPresentation,
  presentationOf,
  readPresentation,
  splitPresentation,
} from './presentation';

const surface = (createSurface: Record<string, unknown> = {}) => [
  { createSurface: { catalogId: 'catalog', surfaceId: 's', ...createSurface }, version: '1.0' },
  {
    updateComponents: {
      components: [{ component: 'Text', id: 'root', text: 'Hi' }],
      surfaceId: 's',
    },
    version: '1.0',
  },
];

describe('presentation', () => {
  it('reads only the two presentations the renderer draws', () => {
    expect(isA2uiPresentation('full')).toBe(true);
    expect(isA2uiPresentation(A2UI_DEFAULT_PRESENTATION)).toBe(true);
    expect(isA2uiPresentation('wide')).toBe(false);
    expect(isA2uiPresentation(undefined)).toBe(false);
  });

  it('reads the ask off the createSurface message of the surface', () => {
    expect(presentationOf(surface({ presentation: 'full' }), 's')).toBe('full');
    expect(presentationOf(surface({ presentation: 'full' }))).toBe('full');
    expect(presentationOf(surface(), 's')).toBeUndefined();
    expect(presentationOf(surface({ presentation: 'full' }), 'other')).toBeUndefined();
  });

  it('keeps presentation off the messages a renderer replays', () => {
    const { operations, presentation } = splitPresentation(surface({ presentation: 'full' }));
    expect(presentation).toBe('full');
    expect(operations[0]).toEqual({
      createSurface: { catalogId: 'catalog', surfaceId: 's' },
      version: '1.0',
    });
    // Everything else is the Agent's own message, untouched.
    expect(operations[1]).toEqual(surface()[1]);
  });

  it('leaves messages that ask for nothing as they are', () => {
    const { operations, presentation } = splitPresentation(surface());
    expect(presentation).toBeUndefined();
    expect(operations).toEqual(surface());
  });

  it('reads a stored surface as inline unless it asked for full', () => {
    expect(readPresentation(surface())).toBe('inline');
    expect(readPresentation(surface({ presentation: 'full' }))).toBe('full');
    expect(readPresentation(surface({ presentation: 'wide' }))).toBe('inline');
  });
});
