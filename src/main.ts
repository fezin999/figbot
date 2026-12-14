#!/usr/bin/env node
import { ZodError } from 'zod';
import { createInterface } from 'node:readline/promises';
import { createElement } from 'react';
import { render } from 'ink';
import { App } from './app.js';
import { loadConfig, setConfig, settings } from './config.js';
import type { Config } from './config.js';
import { diagnostics, version } from './diagnostics.js';
import { classify, FigError } from './errors.js';
import { Operations } from './operations.js';
import { sessionLock, paths } from './storage.js';
import { setupBackground } from './stickers/background-removal.js';
import { Dashboard } from './tui/dashboard.js';

const usage = `FigBot · Figurinhas no seu próprio chat do WhatsApp

  figbot                         Abrir painel
  figbot run                     Rodar em primeiro plano
  figbot login                   Vincular pelo QR no terminal
  figbot logout                  Desvincular após confirmação
  figbot doctor                  Diagnosticar ambiente e rede
  figbot config                  Editar configurações no terminal
  figbot config list             Exibir configurações
  figbot config set CHAVE VALOR  Alterar uma configuração
  figbot stats                   Exibir estatísticas
  figbot logs                    Exibir atividade recente
  figbot setup background-removal Instalar segmentação local em CPU
  figbot --help                  Exibir ajuda
  figbot --version               Exibir versão
`;

function until(app: App, signal: AbortSignal, test: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const dispose = () => {
      unsubscribe();
      signal.removeEventListener('abort', abort);
    };
    const check = () => {
      if (test()) {
        dispose();
        resolve();
      }
    };
    const abort = () => {
      dispose();
      reject(signal.reason);
    };
    const unsubscribe = app.subscribe(check);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    else check();
  });
}

async function dashboard(app: App, command: string | undefined, signal: AbortSignal) {
  const login = command === 'login';
  const instance = render(
    createElement(Dashboard, {
      app,
      initial: login ? 'connection' : command === 'config' ? 'settings' : 'dashboard',
    }),
    { alternateScreen: true, incrementalRendering: true, exitOnCtrlC: false },
  );
  const abort = () => instance.unmount();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  if (command !== 'config') void app.session.start(login).catch(() => {});
  try {
    await instance.waitUntilExit();
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function main(args: string[], signal: AbortSignal) {
  const directory = paths();
  const [command, action, field, value] = args;
  if (args.length === 1 && (command === '--version' || command === '-v')) return console.log(version);
  if (args.length === 1 && (command === '--help' || command === '-h')) return console.log(usage);
  if (command === 'doctor' && args.length === 1) {
    for (const [name, result] of await diagnostics(directory, true))
      console.log(name.padEnd(22), result);
    return;
  }
  if ((command === 'logs' || command === 'stats') && args.length === 1) {
    const config = await loadConfig(directory.settings);
    const {
      state: { stats, events },
    } = await Operations.open(directory.operations, config);
    if (command === 'logs') {
      for (const event of events)
        console.log(JSON.stringify({ ...event, at: new Date(event.at).toISOString() }));
      if (!events.length) console.log('Sem atividade registrada.');
    } else {
      console.log(
        JSON.stringify(
          {
            figurinhas: stats.stickers,
            animadas: stats.animated,
            falhas: stats.failed,
            tamanhoMedioBytes: stats.stickers ? Math.round(stats.bytes / stats.stickers) : 0,
            tempoMedioMs: stats.stickers ? Math.round(stats.ms / stats.stickers) : 0,
          },
          null,
          2,
        ),
      );
    }
    return;
  }
  if (command === 'setup' && action === 'background-removal' && args.length === 2) {
    console.log('Instalando U²-NetP em CPU · modelo de 4,57 MB · Apache-2.0.');
    await setupBackground(directory.background, AbortSignal.any([signal, AbortSignal.timeout(600_000)]));
    console.log('Remoção de fundo disponível.');
    return;
  }
  const tty = !!(process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== 'dumb');
  if (command === 'config') {
    if ((action === 'list' && args.length === 2) || (!action && !tty)) {
      console.log(JSON.stringify(await loadConfig(directory.settings), null, 2));
      return;
    }
    if (
      action === 'set' &&
      args.length === 4 &&
      field &&
      value !== undefined &&
      Object.hasOwn(settings, field)
    ) {
      const release = await sessionLock(directory);
      try {
        await setConfig(
          directory.settings,
          await loadConfig(directory.settings),
          field as keyof Config,
          value,
        );
        console.log('Configuração salva.');
      } finally {
        await release();
      }
      return;
    }
  }
  if (args.length > 1 || ![undefined, 'config', 'login', 'logout', 'run'].includes(command)) {
    console.error('Comando inválido. Use figbot --help.');
    process.exitCode = 2;
    return;
  }
  const mode = !command && !tty ? 'run' : command;
  if ((mode === 'login' || mode === 'logout') && !tty) {
    console.error('Abra um terminal interativo para autenticar ou desvincular.');
    process.exitCode = 2;
    return;
  }
  if (mode === 'logout') {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (
        (await prompt.question('Digite desvincular para confirmar: ', { signal })).trim() !==
        'desvincular'
      )
        return;
    } finally {
      prompt.close();
    }
  }
  const app = await App.open(directory, mode === 'run', mode !== 'logout' && mode !== 'config');
  try {
    if (mode === 'run' || mode === 'logout') {
      await app.session.start();
      if (mode === 'logout') {
        const limit = AbortSignal.any([signal, AbortSignal.timeout(35_000)]);
        await until(
          app,
          limit,
          () =>
            app.session.status === 'CONNECTED' ||
            ['DISCONNECTED', 'ERROR', 'LOGGED_OUT'].includes(app.session.status),
        );
        if (app.session.status !== 'CONNECTED') throw app.session.issue ?? new FigError('connection');
        await app.session.logout();
        await until(app, limit, () => app.session.status === 'LOGGED_OUT');
        console.log('Sessão desvinculada.');
      } else {
        await until(app, signal, () =>
          ['DISCONNECTED', 'LOGGED_OUT', 'ERROR'].includes(app.session.status),
        );
        process.exitCode =
          app.session.status === 'ERROR' && app.session.issue?.code === 'connection' ? 1 : 78;
      }
    } else {
      await dashboard(app, mode, signal);
    }
  } finally {
    await app.close();
  }
}

process.umask(0o077);
const shutdown = new AbortController();
for (const name of ['SIGINT', 'SIGTERM'] as const)
  process.once(name, () => shutdown.abort(new FigError('cancelled')));
try {
  await main(process.argv.slice(2), shutdown.signal);
} catch (error) {
  if (!shutdown.signal.aborted) {
    const exposed = classify(error, 'storage');
    console.error(
      error instanceof ZodError
        ? 'Configuração inválida. Confira o valor e os limites no README.'
        : exposed.message,
    );
    process.exitCode = exposed.code === 'lock' ? 78 : 1;
  }
}
