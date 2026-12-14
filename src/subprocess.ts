import { spawn } from 'node:child_process';
import { FigError } from './errors.js';

export function subprocess(
  command: string,
  args: string[],
  options: {
    signal: AbortSignal;
    maxOutput?: number;
    input?: Buffer;
    env?: NodeJS.ProcessEnv;
    inherit?: boolean;
  },
): Promise<Buffer> {
  options.signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: [
        options.input ? 'pipe' : 'ignore',
        options.inherit ? 'inherit' : 'pipe',
        options.inherit ? 'inherit' : 'ignore',
      ],
      env: options.env,
    });
    const chunks: Buffer[] = [];
    let length = 0;
    let exceeded = false;
    const abort = () => child.kill('SIGKILL');
    options.signal.addEventListener('abort', abort, { once: true });
    if (options.signal.aborted) abort();
    child.stdout?.on('data', (data: Buffer) => {
      length += data.length;
      if (length > (options.maxOutput ?? 1_000_000)) {
        exceeded = true;
        abort();
      } else chunks.push(data);
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(options.input);
    child.once('error', reject);
    child.once('close', (code) => {
      options.signal.removeEventListener('abort', abort);
      if (options.signal.aborted) reject(options.signal.reason);
      else if (exceeded) reject(new FigError('large'));
      else if (code !== 0) reject(new Error('Subprocesso terminou com erro.'));
      else resolve(Buffer.concat(chunks, length));
    });
  });
}
