export type MetricDirection = 'up' | 'down' | 'flat';

const DIRECTIONS = new Set(['up', 'down', 'flat']);

/** Which move a metric's polarity calls good. */
const GOOD_MOVE: Record<string, MetricDirection> = {
  'higher-is-better': 'up',
  'lower-is-better': 'down',
};

/**
 * The direction a change is coloured by: `up` takes the good colour, `down` the bad one.
 *
 * `polarity` says which way is good, so a fall in a lower-is-better metric — latency, error rate,
 * cost — reads green while its figure and delta text still read as a fall. A metric without a
 * polarity keeps the default reading (up good, down bad), and `neutral` greys the change out
 * because neither direction is an improvement.
 *
 * Only the colour is derived here: the renderer draws no arrow (`deltaIcon` stays off), so nothing
 * claims the metric went up.
 */
export const metricDirection = (
  trend: unknown,
  polarity?: unknown,
): MetricDirection | undefined => {
  if (!DIRECTIONS.has(trend as string)) return undefined;

  const direction = trend as MetricDirection;
  if (direction === 'flat') return 'flat';
  if (polarity === 'neutral') return 'flat';

  const good = GOOD_MOVE[polarity as string];
  if (!good) return direction;

  return direction === good ? 'up' : 'down';
};
