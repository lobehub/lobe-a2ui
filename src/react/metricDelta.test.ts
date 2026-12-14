import { describe, expect, it } from 'vitest';

import { metricDirection } from './metricDelta';

describe('metricDirection', () => {
  it('reads a metric without a polarity the default way: up good, down bad', () => {
    expect(metricDirection('up')).toBe('up');
    expect(metricDirection('down')).toBe('down');
    expect(metricDirection('flat')).toBe('flat');
  });

  it('flips the colour of a lower-is-better metric, so a fall reads as an improvement', () => {
    expect(metricDirection('down', 'lower-is-better')).toBe('up');
    expect(metricDirection('up', 'lower-is-better')).toBe('down');
    expect(metricDirection('flat', 'lower-is-better')).toBe('flat');
  });

  it('keeps a higher-is-better metric as it reads', () => {
    expect(metricDirection('up', 'higher-is-better')).toBe('up');
    expect(metricDirection('down', 'higher-is-better')).toBe('down');
  });

  it('greys a neutral metric out, since neither direction is an improvement', () => {
    expect(metricDirection('up', 'neutral')).toBe('flat');
    expect(metricDirection('down', 'neutral')).toBe('flat');
  });

  it('has no opinion on a missing or unknown trend', () => {
    expect(metricDirection(undefined)).toBeUndefined();
    expect(metricDirection('sideways')).toBeUndefined();
    expect(metricDirection({ '@path': '/trend' }, 'lower-is-better')).toBeUndefined();
  });
});
