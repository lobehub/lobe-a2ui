import type { A2uiOperation } from './types';

/**
 * How much room a surface takes where it is drawn: the conversation's reading column (`inline`),
 * or the whole content area (`full`) for a surface the column can't hold, such as a table with
 * several long columns or four options side by side.
 */
export const A2UI_PRESENTATIONS = ['inline', 'full'] as const;

export type A2uiPresentation = (typeof A2UI_PRESENTATIONS)[number];

export const A2UI_DEFAULT_PRESENTATION: A2uiPresentation = 'inline';

export const isA2uiPresentation = (value: unknown): value is A2uiPresentation =>
  typeof value === 'string' && (A2UI_PRESENTATIONS as readonly string[]).includes(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `presentation` is LobeHub's extension of the A2UI `createSurface` message: the spec's message is
 * strict, so it is read off the Agent's message here and kept off the operations a renderer
 * replays, which stay valid for any other renderer.
 */
export const presentationOf = (
  operations: readonly A2uiOperation[],
  surfaceId?: string,
): unknown => {
  for (const operation of operations) {
    const create = operation.createSurface;
    if (!isRecord(create)) continue;
    if (surfaceId !== undefined && create.surfaceId !== surfaceId) continue;
    if ('presentation' in create) return create.presentation;
  }
};

/** The operations without their `createSurface.presentation`, and the value they asked for. */
export const splitPresentation = (
  operations: readonly A2uiOperation[],
): { operations: A2uiOperation[]; presentation: unknown } => {
  const presentation = presentationOf(operations);
  if (presentation === undefined) return { operations: [...operations], presentation };
  return {
    operations: operations.map((operation) => {
      const create = operation.createSurface;
      if (!isRecord(create) || !('presentation' in create)) return operation;
      const { presentation: _ignored, ...rest } = create;
      return { ...operation, createSurface: rest };
    }),
    presentation,
  };
};

/** How a stored surface is drawn: an absent or unknown value reads as `inline`. */
export const readPresentation = (operations: readonly A2uiOperation[]): A2uiPresentation => {
  const asked = presentationOf(operations);
  return isA2uiPresentation(asked) ? asked : A2UI_DEFAULT_PRESENTATION;
};
