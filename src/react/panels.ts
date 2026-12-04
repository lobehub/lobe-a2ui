import type { SurfaceComponentsModel } from '@a2ui/web_core';

/** Components that draw their own boxed panel; everything else sits straight on the floor. */
const PANELS = new Set([
  'Agenda',
  'AreaChart',
  'BarChart',
  'CandlestickChart',
  'Card',
  'CodeBlock',
  'ComparisonTable',
  'DataTable',
  'EntityCard',
  'EventCard',
  'Gauge',
  'Heatmap',
  'KeyValueList',
  'LineChart',
  'LinkCard',
  'LocationCard',
  'MapView',
  'PieChart',
  'PlaceList',
  'ProfileCard',
  'RadarChart',
  'RadialProgress',
  'ReceiptCard',
  'RecipeCard',
  'RouteMap',
  'SankeyChart',
  'ScatterChart',
  'Sparkline',
  'Stat',
  'StatGroup',
  'StockTicker',
  'Timeline',
  'Treemap',
  'WeatherCard',
]);

/**
 * Whether a surface lays out several panels side by side or stacked. Panels inside a panel belong
 * to it and do not count; a template that repeats a panel counts as several.
 */
export const hasSeveralPanels = (components: Pick<SurfaceComponentsModel, 'get'>): boolean => {
  const count = (id: unknown, path: readonly unknown[]): number => {
    if (typeof id !== 'string' || path.includes(id)) return 0;
    const component = components.get(id);
    if (!component) return 0;
    if (PANELS.has(component.type)) return 1;
    const { child, children } = component.properties;
    const below = [...path, id];
    if (Array.isArray(children))
      return children.reduce<number>((sum, next) => sum + count(next, below), 0);
    if (children?.componentId) return count(children.componentId, below) * 2;
    return count(child, below);
  };
  return count('root', []) > 1;
};
