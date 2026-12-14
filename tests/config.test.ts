import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from 'vitest';
import { configSchema, defaults, loadConfig, setConfig } from '../src/config.js';
import { RecentMessages } from '../src/operations.js';
import { download } from '../src/whatsapp/media.js';

test.each([
  { queue: 11 },
  { imageMB: -1 },
  { prefix: 'A' },
  { author: '\u001b[0m' },
  { pendingSeconds: 1 },
  { disableGuard: true },
  { recipient: '112@lid' },
  { quality: 100 },
])('bloqueia parâmetros inseguros %j', (value) => {
  expect(configSchema.safeParse(value).success).toBe(false);
});

test('grava configurações validadas, preserva a anterior em caso de erro e falha fechada em corrupção', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'figbot-config-'));
  const path = join(dir, 'config.json');
  try {
    const config = await loadConfig(path);
    expect(config).toEqual(defaults);
    await setConfig(path, config, 'pendingSeconds', '30');
    await setConfig(path, config, 'autoStart', 'false');
    await expect(setConfig(path, config, 'queue', '11')).rejects.toThrow();
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await loadConfig(path)).toMatchObject({ pendingSeconds: 30, autoStart: false, queue: 10 });
    await writeFile(path, '{');
    await expect(loadConfig(path)).rejects.toThrow();
    await expect(RecentMessages.open(path)).rejects.toThrow();
    expect(await readFile(path, 'utf8')).toBe('{');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('download recusa tamanho declarado excessivo e endereço fora do WhatsApp', async () => {
  await expect(
    download({ kind: 'image', data: { fileLength: 101 } }, 100, AbortSignal.timeout(1000)),
  ).rejects.toMatchObject({ code: 'large' });
  await expect(
    download(
      { kind: 'image', data: { url: 'https://example.invalid/media' } },
      100,
      AbortSignal.timeout(1000),
    ),
  ).rejects.toThrow();
});
