import { getRootFolder } from '@mnaoumov/typescript-dev-toolkit/root';
import { parse } from 'jsonc-parser';
import { readFileSync } from 'node:fs';
import { join } from 'node:path/posix';
import {
  describe,
  expect,
  it
} from 'vitest';

interface WranglerConfig {
  readonly logpush?: boolean;
  readonly observability?: WranglerObservability;
  readonly preview_urls?: boolean;
  readonly tail_consumers?: unknown[];
  readonly workers_dev?: boolean;
}

interface WranglerLogs {
  readonly enabled?: boolean;
  readonly invocation_logs?: boolean;
}

interface WranglerObservability {
  readonly enabled?: boolean;
  readonly logs?: WranglerLogs;
}

function readConfig(): WranglerConfig {
  const text = readFileSync(join(getRootFolder() ?? '.', 'wrangler.jsonc'), 'utf-8');
  return parse(text) as WranglerConfig;
}

describe('wrangler.jsonc', () => {
  const config = readConfig();

  it('switches Workers logs off', () => {
    expect(config.observability?.enabled).toBe(false);
    expect(config.observability?.logs?.enabled).toBe(false);
    expect(config.observability?.logs?.invocation_logs).toBe(false);
  });

  it('sends logs nowhere else', () => {
    expect(config.logpush).toBe(false);
    expect(config.tail_consumers ?? []).toEqual([]);
  });

  it('serves the Worker only on its own domain', () => {
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
  });
});
