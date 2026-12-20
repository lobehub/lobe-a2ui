import { MessageProcessor } from '@a2ui/web_core';

import {
  A2UI_CATALOG_ID,
  A2UI_COMPONENT_NAMES,
  A2UI_DEPRECATED_COMPONENTS,
  A2UI_LIST_LIMITS,
  A2UI_RENDERABLE_COMPONENT_NAMES,
  A2UI_VERSION,
} from './catalog';
import { dataModelOf, resolve, surfaceText, surfaceTitle } from './fallback';
import { iconError } from './icons';
import { A2UI_DEFAULT_PRESENTATION, isA2uiPresentation, splitPresentation } from './presentation';
import { getSchemaCatalog } from './schemaCatalog';
import type { A2uiOperation, A2uiSurfaceRecord } from './types';
import { dropUnknownProps } from './unknownProps';
import { isHttpsUrl } from './url';

export { getSchemaCatalog } from './schemaCatalog';
export { isHttpsUrl } from './url';

/** Bounds on one surface, so a runaway generation can't flood a message. */
export const A2UI_LIMITS = { bytes: 64 * 1024, components: 200, operations: 50 } as const;

/** A2UI 1.0 as CopilotKit 1.83 and some models spell it. Read as the same version. */
const LEGACY_VERSIONS = new Set(['v1.0', 'v1', '1']);

export type ValidateSurfaceResult =
  | { errors: string[]; ok: false }
  | {
      ok: true;
      record: A2uiSurfaceRecord;
      /** Props the catalog doesn't know, dropped from the record instead of failing the card. */
      warnings?: string[];
    };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseOperations = (raw: unknown): unknown => {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/**
 * Every operation in the current version, on this catalog, for one surface. A `createSurface`
 * that carries its components and data model inline (A2UI 1.0 allows both) is split into the
 * `updateComponents` and `updateDataModel` messages it stands for.
 */
export const normalizeOperations = (
  operations: A2uiOperation[],
  surfaceId: string,
): A2uiOperation[] => {
  const normalized = operations.flatMap((operation): A2uiOperation[] => {
    const version = operation.version;
    const next: A2uiOperation = {
      ...operation,
      version:
        version === undefined || (typeof version === 'string' && LEGACY_VERSIONS.has(version))
          ? A2UI_VERSION
          : version,
    };
    if (!isRecord(next.createSurface)) return [next];
    const { components, dataModel, ...create } = next.createSurface;
    const split: A2uiOperation[] = [
      { ...next, createSurface: { ...create, catalogId: A2UI_CATALOG_ID, surfaceId } },
    ];
    if (Array.isArray(components))
      split.push({ updateComponents: { components, surfaceId }, version: next.version });
    if (dataModel !== undefined)
      split.push({
        updateDataModel: { path: '/', surfaceId, value: dataModel },
        version: next.version,
      });
    return split;
  });
  // A model often starts at updateComponents; the surface it means is implied.
  if (!normalized.some((operation) => isRecord(operation.createSurface)))
    normalized.unshift({
      createSurface: { catalogId: A2UI_CATALOG_ID, surfaceId },
      version: A2UI_VERSION,
    });
  return normalized;
};

const componentsOf = (operations: A2uiOperation[]) =>
  operations.flatMap((operation) => {
    const update = operation.updateComponents;
    return isRecord(update) && Array.isArray(update.components)
      ? update.components.filter(isRecord)
      : [];
  });

const surfaceIdsOf = (operations: A2uiOperation[]) =>
  new Set(
    operations.flatMap((operation) =>
      Object.values(operation)
        .filter(isRecord)
        .map((body) => body.surfaceId)
        .filter((id): id is string => typeof id === 'string'),
    ),
  );

const MEDIA_PROPS: Record<string, string[]> = {
  AudioPlayer: ['url'],
  Avatar: ['src', 'image'],
  CarouselMediaItem: ['url', 'href'],
  Citation: ['url'],
  EntityCard: ['image', 'href'],
  EventCard: ['image'],
  Image: ['url'],
  LinkCard: ['href', 'image'],
  ProfileCard: ['avatar'],
  RecipeCard: ['image'],
  Video: ['url', 'posterUrl'],
  VideoEmbed: ['url'],
};
/** Lists whose items carry media: component → [list prop, url key]. */
const MEDIA_LISTS: Record<string, [string, string][]> = {
  EntityCard: [['actions', 'href']],
  ImageGallery: [['images', 'url']],
  ImageGrid: [['images', 'url']],
};
/** SVG path data: commands, numbers and separators, nothing that could carry markup. */
const SVG_PATH = /^[\d\s+,.ACEHLMQSTVZ-]*$/i;

/** Every `openUrl` call in a value, however deeply it sits in actions and checks. */
const openUrlCalls = (value: unknown, found: Record<string, unknown>[] = []) => {
  if (Array.isArray(value)) for (const item of value) openUrlCalls(item, found);
  else if (isRecord(value)) {
    if (value['@call'] === 'openUrl' || value.call === 'openUrl') found.push(value);
    for (const item of Object.values(value)) openUrlCalls(item, found);
  }
  return found;
};

/** Checks the schema can't make: bound data sizes, https-only media and links, icon names. */
const safetyErrors = (component: Record<string, unknown>, model: Record<string, unknown>) => {
  const errors: string[] = [];
  const name = String(component.component);
  const label = `${name} ${String(component.id)}`;

  for (const [key, max] of Object.entries(A2UI_LIST_LIMITS[name] ?? {})) {
    const value = resolve(component[key], model);
    if (Array.isArray(value) && value.length > max)
      errors.push(`${label}: at most ${max} ${key === 'data' ? 'rows' : key}`);
  }

  for (const key of MEDIA_PROPS[name] ?? []) {
    if (component[key] === undefined) continue;
    const value = resolve(component[key], model);
    // A value bound to data that isn't there yet renders nothing; only a present one is checked.
    if (value !== undefined && !isHttpsUrl(value)) errors.push(`${label}: ${key} must be https`);
  }

  for (const [list, key] of MEDIA_LISTS[name] ?? []) {
    const items = resolve(component[list], model);
    if (!Array.isArray(items)) continue;
    items.forEach((item, index) => {
      const value = isRecord(item) ? item[key] : undefined;
      if (value !== undefined && !isHttpsUrl(value))
        errors.push(`${label}: ${list}[${index}].${key} must be https`);
    });
  }

  for (const call of openUrlCalls(component)) {
    const args = isRecord(call.args) ? call.args : {};
    const url = isRecord(args.url) ? undefined : args.url;
    if (url !== undefined && !isHttpsUrl(url)) errors.push(`${label}: openUrl needs an https url`);
  }

  if (name === 'Icon') {
    const iconName = resolve(component.name, model);
    if (isRecord(component.name) && typeof component.name.svgPath === 'string') {
      if (!SVG_PATH.test(component.name.svgPath)) errors.push(`${label}: svgPath is not path data`);
    } else if (typeof iconName === 'string') {
      const error = iconError(iconName);
      if (error) errors.push(`${label}: ${error}`);
    }
  }
  return errors;
};

/**
 * Checks what an Agent drew before it is stored: the A2UI message and component schemas of the
 * merged catalog, then the safety limits. Returns the record to store, or the errors to hand back
 * to the Agent so it can fix its call. Accepts operations as an array or a JSON string.
 */
export interface ValidateSurfaceOptions {
  /**
   * Accept the retired 1.x components, as stored cards and their upgrades use them. New cards
   * from an Agent never set this.
   */
  allowDeprecated?: boolean;
  /** The components the active catalogs offer; defaults to the whole catalog. */
  components?: ReadonlySet<string>;
  /** The functions the active catalogs offer; defaults to all of them. */
  functions?: ReadonlySet<string>;
}

/** Every `@call` name in a value. */
const calledFunctions = (value: unknown, found = new Set<string>()) => {
  if (Array.isArray(value)) for (const item of value) calledFunctions(item, found);
  else if (isRecord(value)) {
    const call = value['@call'] ?? value.call;
    if (typeof call === 'string') found.add(call);
    for (const item of Object.values(value)) calledFunctions(item, found);
  }
  return found;
};

/**
 * Props that place another component, by id, inside this one. A Modal's `trigger` only points at
 * a component placed elsewhere, so it is not one.
 */
const CHILD_PROPS = ['child', 'children', 'content', 'contentChild'];

/**
 * A surface is a tree: each component sits under one parent. One listed under two (a Section's
 * child repeated in the root Column, say) renders twice, so it is refused with the fix.
 */
const parentErrors = (components: Record<string, unknown>[]) => {
  // An incremental update sends a component again; its latest definition is the one that counts.
  const latest = [...new Map(components.map((component) => [component.id, component])).values()];
  const ids = new Set(latest.map((component) => component.id));
  const parents = new Map<string, string[]>();
  for (const component of latest)
    for (const prop of CHILD_PROPS) {
      const value = component[prop];
      const refs = Array.isArray(value) ? value : [value];
      for (const ref of new Set(refs))
        if (typeof ref === 'string' && ids.has(ref))
          parents.set(ref, [...(parents.get(ref) ?? []), String(component.id)]);
    }
  return [...parents].flatMap(([id, under]) =>
    under.length > 1
      ? [`${id} is placed under ${under.join(' and ')}: list each component under one parent only`]
      : [],
  );
};

export const validateSurface = (
  raw: unknown,
  options: ValidateSurfaceOptions = {},
): ValidateSurfaceResult => {
  const allowed =
    options.components ??
    (options.allowDeprecated ? A2UI_RENDERABLE_COMPONENT_NAMES : A2UI_COMPONENT_NAMES);
  const parsed = parseOperations(raw);
  if (!Array.isArray(parsed) || parsed.length === 0)
    return { errors: ['operations must be a non-empty array of A2UI messages'], ok: false };
  if (parsed.length > A2UI_LIMITS.operations)
    return { errors: [`At most ${A2UI_LIMITS.operations} operations per surface`], ok: false };
  if (JSON.stringify(parsed).length > A2UI_LIMITS.bytes)
    return { errors: [`A surface must stay under ${A2UI_LIMITS.bytes / 1024} KB`], ok: false };
  if (!parsed.every(isRecord)) return { errors: ['Every operation must be an object'], ok: false };

  const ids = surfaceIdsOf(parsed);
  if (ids.size > 1)
    return {
      errors: ['Draw one surface per call: every operation must name the same surfaceId'],
      ok: false,
    };
  const surfaceId = [...ids][0] ?? 'main';
  const { operations: presented, presentation: asked } = splitPresentation(
    normalizeOperations(parsed, surfaceId),
  );
  if (asked !== undefined && !isA2uiPresentation(asked))
    return {
      errors: [`presentation must be "inline" or "full", not ${JSON.stringify(asked)}`],
      ok: false,
    };
  const presentation = isA2uiPresentation(asked) ? asked : A2UI_DEFAULT_PRESENTATION;
  const { dropped, operations } = dropUnknownProps(presented);

  const errors: string[] = [];
  const components = componentsOf(operations);
  const model = dataModelOf(operations);
  if (components.length === 0) errors.push('No components: send updateComponents with a root');
  if (components.length > A2UI_LIMITS.components)
    errors.push(`At most ${A2UI_LIMITS.components} components per surface`);
  for (const component of components) {
    const name = component.component;
    if (
      !options.allowDeprecated &&
      typeof name === 'string' &&
      name in A2UI_DEPRECATED_COMPONENTS
    ) {
      errors.push(
        `${name} (${String(component.id)}) is retired: use ${A2UI_DEPRECATED_COMPONENTS[name]}`,
      );
      continue;
    }
    if (typeof name !== 'string' || !allowed.has(name)) {
      errors.push(
        `Unknown component "${String(name)}" (${String(component.id)}). Use one of: ${[...allowed].join(', ')}`,
      );
      continue;
    }
    if (options.functions)
      for (const call of calledFunctions(component))
        if (!call.startsWith('@') && !options.functions.has(call))
          errors.push(
            `${name} ${String(component.id)}: unknown function "${call}". Use one of: ${[...options.functions].join(', ')}`,
          );
    errors.push(...safetyErrors(component, model));
  }
  if (components.length > 0 && !components.some((component) => component.id === 'root'))
    errors.push('One component must have id "root"');
  errors.push(...parentErrors(components));
  if (errors.length > 0) return { errors: [...new Set(errors)], ok: false };

  const processor = new MessageProcessor([getSchemaCatalog()] as never, undefined, {
    outboundListener: (message: unknown) => {
      const error = isRecord(message) && isRecord(message.error) ? message.error : undefined;
      if (error) errors.push(String(error.message ?? error.code));
    },
    unifiedOutbound: true,
  } as never);
  try {
    processor.processMessages(operations as never);
  } catch (error) {
    errors.push((error as Error).message);
  }
  if (errors.length > 0) return { errors: [...new Set(errors)], ok: false };

  const title = surfaceTitle(operations);
  return {
    ok: true,
    ...(dropped.length > 0 && { warnings: dropped.map((prop) => `Ignored unknown prop ${prop}`) }),
    record: {
      catalogId: A2UI_CATALOG_ID,
      fallback: title ?? surfaceText(operations, 120),
      operations,
      // Stored explicitly, so a renderer never has to guess; older records simply have none.
      presentation,
      surfaceId,
      title,
      version: A2UI_VERSION,
    },
  };
};
