import { describe, expect, it } from 'vitest';

import { BASIC_CATALOG_DOCUMENT } from '../catalog';
import {
  createA2uiProcessor,
  getA2uiSystemPrompt,
  runA2uiDocsTool,
  runA2uiTool,
} from '../processor';
import { buildA2uiPrompt } from '.';

/** What the official Direct JSON generator injects for the basic catalog alone, without examples. */
const officialPromptSize = () =>
  buildA2uiPrompt({ catalog: BASIC_CATALOG_DOCUMENT, examples: false }).length;

/**
 * The official A2UI playground's always-on prompt: its `a2ui-playground` skill for the catalog this
 * one follows (CopilotKit, MIT), 48,083 characters.
 */
const OFFICIAL_PLAYGROUND_PROMPT_SIZE = 48_083;

describe('progressive prompt', () => {
  // The official prompt describes its 121 components in full; ours indexes 80-odd in one line each.
  it('always injects well under the official playground prompt', () => {
    expect(getA2uiSystemPrompt().length).toBeLessThan(OFFICIAL_PLAYGROUND_PROMPT_SIZE * 0.56);
  });

  it('stays under the official full prompt for the basic catalog alone', () => {
    expect(getA2uiSystemPrompt().length).toBeLessThan(officialPromptSize());
  });

  it('indexes every component and function in one line each, with their props', () => {
    const prompt = getA2uiSystemPrompt();
    expect(prompt).toMatch(/- LineChart\(title\?: string, subtitle\?: string/);
    expect(prompt).toMatch(/- StatGroup\(items: \{label, value, delta\?, trend\?: "up"\|"down"\|"flat"\}\[\]/);
    // Retired 1.x components and props kept for replay stay out of the index.
    expect(prompt).not.toMatch(/- Metrics\(/);
    expect(prompt).not.toMatch(/Avatar\([^)]*shape\?/);
    expect(prompt).toMatch(/- Tabs\(tabs: \{title, child\}\[\]/);
    // A field of a list item that takes fixed values names them, or a model guesses "success".
    expect(prompt).toMatch(
      /- Timeline\(items: \{title, time\?, description\?, status\?: "done"\|"current"\|"upcoming", icon\?\}\[\]/,
    );
    expect(prompt).toMatch(/- formatCurrency\(value, currency, decimals\?, grouping\?\) → string/);
  });

  it('reads the full schema and the smallest examples of the asked components on demand', () => {
    const docs = runA2uiDocsTool({ components: ['DataTable', 'formatNumber', 'Map'] });
    expect(docs).toContain('Not in the catalog: Map');
    expect(docs).toContain('---BEGIN A2UI JSON SCHEMA---');
    expect(docs).toContain('"DataTable"');
    expect(docs).toContain('"formatNumber"');
    expect(docs).not.toContain('"LineChart":');
    expect(docs).toContain('### Examples:');
  });

  it('advertises the DataTable link format, with a copyable example on demand', () => {
    // The always-on index says a link column exists; the docs carry the shape and a small example.
    expect(getA2uiSystemPrompt()).toMatch(
      /- DataTable\(.*whose "link" cells open a PR, branch, issue/,
    );
    const docs = runA2uiDocsTool({ components: ['DataTable'] });
    expect(docs).toContain('"format":"link"');
    expect(docs).toContain('row-level link');
    expect(docs).toContain('https://github.com/lobehub/lobehub/pull/300');
  });

  it('returns the schemas of the components a failed card got wrong', () => {
    const result = runA2uiTool({
      operations: [
        {
          updateComponents: {
            components: [{ component: 'PieChart', data: [{ label: 'a' }], id: 'root' }],
            surfaceId: 's',
          },
          version: '1.0',
        },
      ],
    });
    expect(result.success).toBe(false);
    expect(result.content).toContain('Schemas of the components involved');
    expect(result.content).toContain('"PieChart"');
  });

  it('keeps the official full prompt available', () => {
    const full = createA2uiProcessor({ prompt: 'full' }).promptSnippet;
    expect(full).toContain('---BEGIN A2UI JSON SCHEMA---');
    expect(full.length).toBeGreaterThan(getA2uiSystemPrompt().length * 3);
  });
});
