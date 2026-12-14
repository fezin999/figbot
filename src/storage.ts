import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { FigError } from './errors.js';

export function paths() {
  const home = homedir();
  function base(key: string, fallback: string) {
    const value = process.env[key];
    return join(value && isAbsolute(value) ? value : join(home, fallback), 'figbot');
  }
  const config = base('XDG_CONFIG_HOME', '.config');
  const data = base('XDG_DATA_HOME', '.local/share');
  const state = base('XDG_STATE_HOME', '.local/state');
  const cache = base('XDG_CACHE_HOME', '.cache');
  const runtime = base('XDG_RUNTIME_DIR', '.local/state');
  return {
    config,
    data,
    state,
    cache,
    runtime,
    settings: join(config, 'config.json'),
    auth: join(data, 'session.json'),
    recent: join(state, 'recent.json'),
    operations: join(state, 'operations.json'),
    background: join(data, 'background-removal'),
  };
}

export type Paths = ReturnType<typeof paths>;

export async function privateDir(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.()) throw new FigError('storage');
  if ((stat.mode & 0o777) !== 0o700) await chmod(path, 0o700);
}

export async function readJSON(
  path: string,
  limit = 16_000_000,
  reviver?: Parameters<typeof JSON.parse>[1],
): Promise<unknown> {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.size > limit)
      throw new FigError('storage');
    if ((stat.mode & 0o777) !== 0o600) await chmod(path, 0o600);
    return JSON.parse(await readFile(path, 'utf8'), reviver) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new FigError('storage');
  }
}

export function writeJSON(path: string, value: unknown) {
  return writeSnapshot(path, JSON.stringify(value));
}

export async function writeSnapshot(path: string, data: string) {
  if (Buffer.byteLength(data) > 16_000_000) throw new FigError('storage');
  const directory = dirname(path);
  await privateDir(directory);
  const temp = join(directory, '.write-' + randomUUID());
  try {
    const file = await open(temp, 'wx', 0o600);
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
    const parent = await open(directory, 'r');
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
  } finally {
    await rm(temp, { force: true });
  }
}

export async function acquireLock(path: string) {
  await privateDir(dirname(path));
  const handle = await open(path, 'a', 0o600);
  // O descritor herdado pelo flock compartilha a trava com este processo até close().
  const result = spawnSync('flock', ['--nonblock', '--conflict-exit-code', '73', '3'], {
    stdio: ['ignore', 'ignore', 'ignore', handle.fd],
    timeout: 5000,
  });
  if (result.status !== 0) {
    await handle.close();
    throw new FigError(result.status === 73 ? 'lock' : 'storage');
  }
  return () => handle.close();
}

export async function sessionLock(paths: Paths) {
  // A trava nos dados também cobre processos que receberam XDG_RUNTIME_DIR diferentes.
  const data = await acquireLock(join(paths.data, 'session.lock'));
  try {
    const runtime =
      paths.runtime === paths.data ? undefined : await acquireLock(join(paths.runtime, 'instance.lock'));
    return async () => {
      try {
        await runtime?.();
      } finally {
        await data();
      }
    };
  } catch (error) {
    await data();
    throw error;
  }
}
