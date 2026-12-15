import { A2uiSurface } from '@a2ui/react';
import { MessageProcessor } from '@a2ui/web_core';
import { Catalog } from '@a2ui/web_core/v1_0';
import { createStaticStyles, cx, Flexbox, Text } from '@lobehub/ui';
import { A2uiScope } from '@lobehub/ui/a2ui';
import { memo, useEffect, useMemo, useRef, useState } from 'react';

import { A2UI_CATALOG_ID, A2UI_VERSION } from '../constants';
import { upgradeLegacyOperations } from '../legacy';
import { readPresentation } from '../presentation';
import type { A2uiActionPayload, A2uiSurfaceRecord, A2uiSurfaceState } from '../types';
import { createLobeFunctions, LOBE_COMPONENTS } from './components';
import { a2ui } from './components/a2ui';
import { useA2uiHost } from './host';
import { hasSeveralPanels } from './panels';
import { A2uiRecordContext } from './record';

/** One rendering catalog per locale: formatNumber, formatDate and the rest read it. */
const lobeCatalogs = new Map<string, Catalog<never>>();
const getLobeCatalog = (locale: string | undefined) => {
  const key = locale ?? '';
  let catalog = lobeCatalogs.get(key);
  if (!catalog)
    lobeCatalogs.set(
      key,
      (catalog = new Catalog(
        A2UI_CATALOG_ID,
        A2UI_VERSION,
        LOBE_COMPONENTS as never,
        createLobeFunctions(locale) as never,
      ) as Catalog<never>),
    );
  return catalog;
};

const styles = createStaticStyles(({ css }) => ({
  root: css`
    width: 100%;
    max-width: 680px;
  `,
  /**
   * The whole content area. A surface whose cells can't shrink into the reading column, such as a
   * table with several long columns or four options side by side, asks for this in its
   * `createSurface` message (`presentation: "full"`) instead of being clipped or scrolled.
   */
  full: css`
    max-width: none;
  `,
  submitted: css`
    pointer-events: none;
    opacity: 0.64;
  `,
}));

export interface SurfaceViewProps {
  /**
   * Optional dynamic data model for live or time-travel surfaces. When this changes while
   * `record.operations` stays the same, `SurfaceView` dispatches an incremental `updateDataModel`
   * message into the existing `MessageProcessor` instead of recreating it, preserving local UI
   * state such as active tabs, search text, and table pagination.
   */
  dataModel?: Record<string, unknown>;
  /** Called when a person triggers an action; the host sends it to the Agent. */
  onAction?: (action: A2uiActionPayload) => void;
  record: A2uiSurfaceRecord;
  /** A submitted surface stays visible but takes no more input. */
  state?: A2uiSurfaceState;
}

/**
 * Draws one stored surface. Each record replays into its own processor, so surfaces in a
 * conversation never share data models, and a record that fails to replay falls back to its text.
 */
export const SurfaceView = memo<SurfaceViewProps>(({ dataModel, record, state, onAction }) => {
  const locale = useA2uiHost()?.locale;
  const latestDataModelRef = useRef(dataModel);
  latestDataModelRef.current = dataModel;
  const appliedDataModelRef = useRef<{
    dataModel: Record<string, unknown> | undefined;
    processor: MessageProcessor | null;
  }>({ dataModel: undefined, processor: null });

  const processor = useMemo(() => {
    const next = new MessageProcessor([getLobeCatalog(locale)] as never);
    try {
      // Cards stored before 1.1 are rewritten into today's catalog before they replay.
      next.processMessages(upgradeLegacyOperations(record.operations, locale) as never);
      if (latestDataModelRef.current !== undefined) {
        next.processMessages([
          {
            updateDataModel: {
              path: '/',
              surfaceId: record.surfaceId,
              value: latestDataModelRef.current,
            },
            version: A2UI_VERSION,
          },
        ] as never);
      }
    } catch {
      return null;
    }
    appliedDataModelRef.current = { dataModel: latestDataModelRef.current, processor: next };
    return next;
  }, [record.operations, record.surfaceId, locale]);

  useEffect(() => {
    if (!processor || dataModel === undefined) return;
    if (
      appliedDataModelRef.current.processor === processor &&
      appliedDataModelRef.current.dataModel === dataModel
    ) {
      return;
    }
    try {
      processor.processMessages([
        {
          updateDataModel: {
            path: '/',
            surfaceId: record.surfaceId,
            value: dataModel,
          },
          version: A2UI_VERSION,
        },
      ] as never);
      appliedDataModelRef.current = { dataModel, processor };
    } catch {
      // Keep the last valid data model rendered when an incremental update fails.
    }
  }, [processor, record.surfaceId, dataModel]);

  const surface = processor?.model.surfacesMap.get(record.surfaceId) ?? null;

  useEffect(() => {
    if (!processor || !onAction) return;
    const subscription = processor.model.onAction.subscribe((action) =>
      onAction(action as A2uiActionPayload),
    );
    return () => subscription.unsubscribe();
  }, [processor, onAction]);

  if (!surface) return record.fallback ? <Text type="secondary">{record.fallback}</Text> : null;

  const submitted = state?.status === 'submitted';
  const presentation = record.presentation ?? readPresentation(record.operations);
  const full = presentation === 'full';
  return (
    <div
      aria-disabled={submitted || undefined}
      className={cx(styles.root, full && styles.full, submitted && styles.submitted)}
      data-a2ui-presentation={presentation}
    >
      {/* A plain floor; the official playground's dot grid only under several panels. */}
      <div
        className={cx(a2ui.floor, hasSeveralPanels(surface.componentsModel) && a2ui.dots)}
        data-a2ui="floor"
      >
        <A2uiScope>
          <A2uiRecordContext value={record}>
            <A2uiSurface surface={surface as never} />
          </A2uiRecordContext>
        </A2uiScope>
      </div>
    </div>
  );
});

SurfaceView.displayName = 'A2uiSurfaceView';

export interface HostedSurfaceProps {
  /** Optional incremental data model override for live/time-travel cards. */
  dataModel?: Record<string, unknown>;
  record: A2uiSurfaceRecord;
}

/**
 * One stored surface wired to the enclosing host: its actions go to `host.sendAction`, and once
 * one is accepted (or the record says it was submitted) the surface turns read-only. Hosts render
 * this instead of handling submission themselves.
 */
export const HostedSurface = memo<HostedSurfaceProps>(({ dataModel, record }) => {
  const host = useA2uiHost();
  const [local, setLocal] = useState<A2uiSurfaceState>();
  // Set synchronously, so a second click while the first is sending, or before the surface
  // re-renders read-only, sends nothing; cleared if the host refused, so the person can retry.
  const busy = useRef(false);
  const state = local ?? record.state;
  const open = state?.status !== 'submitted';
  const onAction = useMemo(
    () =>
      host?.canAct && open
        ? async (action: A2uiActionPayload) => {
            if (busy.current) return;
            busy.current = true;
            let accepted = false;
            try {
              accepted = await host.sendAction(action, record);
            } finally {
              busy.current = accepted;
            }
            if (accepted)
              setLocal({ action, status: 'submitted', submittedAt: new Date().toISOString() });
          }
        : undefined,
    [host, open, record],
  );
  return <SurfaceView dataModel={dataModel} record={record} state={state} onAction={onAction} />;
});

HostedSurface.displayName = 'A2uiHostedSurface';

/** A message's or a step's surfaces, in order, each wired to the enclosing host. */
export const SurfaceList = memo<{ gap?: number; surfaces: readonly A2uiSurfaceRecord[] }>(
  ({ surfaces, gap = 8 }) =>
    surfaces.length === 0 ? null : (
      <Flexbox gap={gap}>
        {surfaces.map((surface) => (
          <HostedSurface key={surface.surfaceId} record={surface} />
        ))}
      </Flexbox>
    ),
);

SurfaceList.displayName = 'A2uiSurfaceList';
