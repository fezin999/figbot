import { constants } from 'node:fs';
import { access, lstat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { defaults, loadConfig } from './config.js';
import type { Paths } from './storage.js';
import { verifyBackground } from './stickers/background-removal.js';
import { subprocess } from './subprocess.js';
import { Operations, RecentMessages } from './operations.js';
import { AuthStore } from './whatsapp/auth-store.js';

const require = createRequire(import.meta.url);
export const version = (require('../package.json') as { version: string }).version;
export const baileysVersion = (require('@whiskeysockets/baileys/package.json') as { version: string })
  .version;

async function command(name: string, args: string[]) {
  try {
    return (
      (await subprocess(name, args, { signal: AbortSignal.timeout(3500) })).toString().split('\n')[0] ??
      'Disponível'
    );
  } catch {
    return 'Indisponível';
  }
}

async function permissions(path: string) {
  try {
    const stat = await lstat(path);
    await access(path, constants.R_OK | constants.W_OK | constants.X_OK);
    return stat.isDirectory() && stat.uid === process.getuid?.()
      ? (stat.mode & 0o777).toString(8).padStart(4, '0')
      : 'Diretório inválido';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Criado no primeiro uso' : 'Inacessível';
  }
}

async function connection() {
  try {
    const response = await fetch('https://web.whatsapp.com/', {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    return `HTTPS acessível · HTTP ${response.status}`;
  } catch {
    return 'HTTPS indisponível a partir deste processo';
  }
}

export async function diagnostics(paths: Paths, network = false): Promise<[string, string][]> {
  const [ffmpeg, ffprobe, background, config, data, state, cache, runtime, auth, valid, net, flock] =
    await Promise.all([
      command('ffmpeg', ['-version']),
      command('ffprobe', ['-version']),
      verifyBackground(paths.background).catch(() => false),
      permissions(paths.config),
      permissions(paths.data),
      permissions(paths.state),
      permissions(paths.cache),
      permissions(paths.runtime),
      AuthStore.open(paths.auth)
        .then((store) => (store.paired ? 'Credenciais locais presentes' : 'Sem pareamento'))
        .catch(() => 'Credenciais corrompidas ou inacessíveis'),
      loadConfig(paths.settings)
        .then(() => 'Válida')
        .catch(() => 'Inválida ou inacessível'),
      network ? connection() : Promise.resolve('HTTPS/WSS para WhatsApp e CDN de mídia'),
      command('flock', ['--version']),
    ]);
  const [recent, operations] = await Promise.all([
    RecentMessages.open(paths.recent)
      .then(() => 'válido')
      .catch(() => 'inválido'),
    Operations.open(paths.operations, defaults)
      .then(() => 'válido')
      .catch(() => 'inválido'),
  ]);
  return [
    ['FigBot', version],
    ['Node.js', process.version + ' · ' + process.arch],
    ['Shell', process.env.SHELL ?? 'Indeterminado'],
    ['Baileys', baileysVersion],
    ['Sharp / libvips', sharp.versions.sharp + ' / ' + sharp.versions.vips],
    ['FFmpeg', ffmpeg],
    ['FFprobe', ffprobe],
    ['flock', flock],
    ['Remoção de fundo', background ? 'Disponível · U²-NetP / CPU' : 'Opcional indisponível'],
    ['Configuração', valid],
    ['Permissões', `config ${config} · dados ${data} · estado ${state} · cache ${cache}`],
    ['Runtime XDG', runtime],
    ['Estado', `deduplicação ${recent} · histórico ${operations}`],
    ['Sessão', auth],
    ['Rede', net],
  ];
}

export function uptime(started: number) {
  const minutes = Math.floor((Date.now() - started) / 60_000);
  if (minutes < 1) return 'Uptime < 1 min';
  const hours = Math.floor(minutes / 60);
  return hours ? `Uptime ${hours} h ${minutes % 60} min` : `Uptime ${minutes} min`;
}
