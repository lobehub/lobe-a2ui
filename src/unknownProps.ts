import { getSchemaCatalog } from './schemaCatalog';
import type { A2uiOperation } from './types';

type Schema = {
  safeParse: (value: unknown) => {
    error?: { issues: { code: string; keys?: string[]; path: (number | string)[] }[] };
    success: boolean;
  };
};

/** Keys of the A2UI component envelope, not props: the component schema never sees them. */
const ENVELOPE_KEYS = new Set([
  'accessibility',
  'catalogId',
  'checks',
  'component',
  'id',
  'metadata',
]);
const isEnvelopeKey = (key: string) => ENVELOPE_KEYS.has(key) || key.startsWith('@');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const schemaOf = (name: unknown): Schema | undefined => {
  if (typeof name !== 'string') return;
  const api = (
    getSchemaCatalog() as unknown as { components: Map<string, { schema?: Schema }> }
  ).components.get(name);
  return api?.schema && typeof api.schema.safeParse === 'function' ? api.schema : undefined;
};

/**
 * Paths of the keys a schema rejects only for being unknown. Keys inside a union stay: which
 * branch was meant is a guess, so those still fail the card.
 */
const unknownKeyPaths = (schema: Schema, props: Record<string, unknown>) => {
  const result = schema.safeParse(props);
  if (result.success || !result.error) return [];
  return result.error.issues
    .filter((issue) => issue.code === 'unrecognized_keys')
    .flatMap((issue) => (issue.keys ?? []).map((key) => [...issue.path, key]));
};

const deleteAt = (target: unknown, path: (number | string)[]) => {
  let node = target;
  for (const step of path.slice(0, -1)) {
    if (!isRecord(node) && !Array.isArray(node)) return false;
    node = (node as Record<string, unknown>)[step as string];
  }
  const key = path.at(-1) as string;
  if (!isRecord(node) || !(key in node)) return false;
  delete node[key];
  return true;
};

/**
 * A component without the props its catalog schema doesn't know. A model often adds one the
 * component never had (`tone` on a Callout, `title` on a List); the renderer would ignore it,
 * so it shouldn't cost the whole card. Wrong values for known props still fail.
 */
const withoutUnknownProps = (component: Record<string, unknown>, dropped: string[]) => {
  const schema = schemaOf(component.component);
  if (!schema) return component;
  const props: Record<string, unknown> = structuredClone(
    Object.fromEntries(Object.entries(component).filter(([key]) => !isEnvelopeKey(key))),
  );
  let changed = false;
  // Dropping a key can let the parse reach objects it stopped at; a few passes settle it.
  for (let pass = 0; pass < 3; pass++) {
    const paths = unknownKeyPaths(schema, props).filter((path) => deleteAt(props, path));
    if (paths.length === 0) break;
    changed = true;
    for (const path of paths)
      dropped.push(`${String(component.component)} ${String(component.id)}: ${path.join('.')}`);
  }
  if (!changed) return component;
  const envelope = Object.fromEntries(
    Object.entries(component).filter(([key]) => isEnvelopeKey(key)),
  );
  return { ...envelope, ...props };
};

/** Operations with every component's unknown props dropped, and which props went. */
export const dropUnknownProps = (operations: A2uiOperation[]) => {
  const dropped: string[] = [];
  const next = operations.map((operation) => {
    const update = operation.updateComponents;
    if (!isRecord(update) || !Array.isArray(update.components)) return operation;
    return {
      ...operation,
      updateComponents: {
        ...update,
        components: update.components.map((component) =>
          isRecord(component) ? withoutUnknownProps(component, dropped) : component,
        ),
      },
    };
  });
  return { dropped, operations: dropped.length > 0 ? next : operations };
};
