import { Box, Text, useApp, useInput, useWindowSize } from 'ink';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { stripVTControlCharacters } from 'node:util';
import type { App } from '../app.js';
import { setConfig } from '../config.js';
import type { Config } from '../config.js';
import { diagnostics, uptime, version } from '../diagnostics.js';
import type { Activity } from '../operations.js';
import { backgroundAvailable } from '../stickers/background-removal.js';
import { qrLines } from './qr.js';

type Screen = 'dashboard' | 'connection' | 'settings' | 'activity' | 'diagnostics' | 'confirm';
const fields: readonly [keyof Config, string, string][] = [
  ['prefix', 'Prefixo', '! ou outro sinal'],
  ['pack', 'Pack', '1–64 caracteres'],
  ['author', 'Autor', '1–64 caracteres'],
  ['fit', 'Enquadramento', 'contain / crop'],
  ['quality', 'Qualidade', '50–95'],
  ['imageMB', 'Imagem (MB)', '1–20'],
  ['videoMB', 'Vídeo (MB)', '1–30'],
  ['megapixels', 'Megapixels', '1–40'],
  ['timeoutSeconds', 'Tempo de trabalho (s)', '5–180'],
  ['queue', 'Capacidade da fila', '1–10'],
  ['pendingSeconds', 'Espera de mídia (s)', '5–300'],
  ['reconnect', 'Reconexão automática', 'true / false'],
  ['autoStart', 'Ativar ao conectar', 'true / false'],
  ['logLevel', 'Logs', 'debug / info / warn'],
];

function eventLine(event: Activity) {
  return [
    new Date(event.at).toLocaleTimeString('pt-BR'),
    event.status,
    event.operation,
    event.format,
    event.bytes === undefined ? undefined : `${(event.bytes / 1000).toFixed(1)} kB`,
    event.ms === undefined ? undefined : `${event.ms} ms`,
    event.detail,
  ]
    .filter(Boolean)
    .join(' · ');
}

const menu = [
  'Conexão WhatsApp',
  'Ativar / pausar',
  'Configurações',
  'Atividade',
  'Diagnóstico',
  'Sair',
];

export function Dashboard({ app, initial = 'dashboard' }: { app: App; initial?: Screen }) {
  useSyncExternalStore(app.subscribe, app.snapshot);
  const { exit } = useApp();
  const { columns, rows } = useWindowSize();
  const [screen, setScreen] = useState<Screen>(initial);
  const [selected, select] = useState(0);
  const [editing, edit] = useState<string>();
  const [notice, setNotice] = useState('');
  const [diagnosis, setDiagnosis] = useState<[string, string][]>([]);
  const [optional, setOptional] = useState<boolean>();
  const [working, setWorking] = useState(false);
  const [pairing, setPairing] = useState(initial === 'connection');
  const [, tick] = useState(0);
  const status = app.session.status;

  useEffect(() => {
    if (pairing && status === 'CONNECTED') {
      setPairing(false);
      go('dashboard');
    }
  }, [status, pairing]);

  useEffect(() => {
    void backgroundAvailable(app.paths.background).then(setOptional);
  }, [app.paths.background]);

  const waiting = app.messages.waiting;
  useEffect(() => {
    if (screen !== 'dashboard') return;
    // Atualize o painel só quando o tempo exibido mudar.
    const period = waiting ? 1000 : 60_000;
    const delay = period - ((Date.now() - app.operations.started) % period);
    const timer = setTimeout(() => tick((value) => value + 1), delay);
    return () => clearTimeout(timer);
  });
  useEffect(() => {
    if (screen === 'diagnostics') {
      let cancelled = false;
      void diagnostics(app.paths, true).then((value) => {
        if (!cancelled) setDiagnosis(value);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [screen]);

  function go(next: Screen) {
    setScreen(next);
    select(0);
    edit(undefined);
    setNotice('');
  }

  function action(call: () => Promise<unknown>) {
    if (working) return;
    setWorking(true);
    setNotice('');
    void call()
      .catch(() => setNotice('Operação indisponível. Consulte o estado da sessão ou o diagnóstico.'))
      .finally(() => setWorking(false));
  }

  const connectionMenu = ['Conectar / gerar QR', 'Reconectar sessão', 'Desvincular sessão', 'Voltar'];
  const activity = [...app.operations.state.events].reverse();
  const options =
    screen === 'dashboard'
      ? menu.map((item, index) => (index === 1 ? (app.enabled ? 'Pausar bot' : 'Ativar bot') : item))
      : screen === 'connection'
        ? connectionMenu
        : screen === 'settings'
          ? fields.map(([key, label]) => `${label}  ·  ${app.config[key]}`)
          : screen === 'confirm'
            ? ['Voltar', 'Confirmar desvinculação']
            : [];
  const length = options.length || (screen === 'diagnostics' ? diagnosis.length : activity.length);
  const qr = useMemo(() => {
    if (!app.session.qr || screen !== 'connection') return;
    const big = qrLines(app.session.qr, false);
    return columns >= stripVTControlCharacters(big[0] ?? '').length + 2 && rows >= big.length + 4
      ? big
      : qrLines(app.session.qr, true);
  }, [app.session.qr, columns, rows, screen]);
  const qrFits =
    qr && columns >= stripVTControlCharacters(qr[0] ?? '').length + 2 && rows >= qr.length + 3;

  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      exit();
      return;
    }
    if (editing !== undefined) {
      if (key.escape) {
        edit(undefined);
        setNotice('');
      } else if (key.return && !working) {
        const field = fields[selected];
        if (field)
          action(async () => {
            try {
              await setConfig(app.paths.settings, app.config, field[0], editing);
              edit(undefined);
              app.changed();
              setNotice('Configuração salva.');
            } catch {
              setNotice('Valor inválido ou indisponível para gravação.');
            }
          });
      } else if (key.backspace || key.delete) edit([...editing].slice(0, -1).join(''));
      else if (!key.ctrl && !key.meta && input && /^[^\p{C}]+$/u.test(input))
        edit((editing + input).slice(0, 128));
      return;
    }
    if (input.toLowerCase() === 'q') {
      exit();
      return;
    }
    if (key.escape) {
      if (screen !== 'dashboard') go(screen === 'confirm' ? 'connection' : 'dashboard');
      return;
    }
    if (qrFits) return;
    if (key.upArrow) select(Math.max(0, selected - 1));
    if (key.downArrow) select(Math.min(Math.max(0, length - 1), selected + 1));
    if (screen === 'dashboard' && input.toLowerCase() === 'p') app.toggle();
    if (screen === 'connection' && input.toLowerCase() === 'r') action(() => app.session.reconnect());
    if (!key.return || working) return;
    if (screen === 'dashboard') {
      if (selected === 0) {
        go('connection');
        if (app.session.issue?.code === 'loginRequired' || status === 'LOGGED_OUT') {
          setPairing(true);
          action(() => app.session.start(true));
        }
      } else if (selected === 1) app.toggle();
      else if (selected === 5) exit();
      else go((['settings', 'activity', 'diagnostics'] as const)[selected - 2] ?? 'dashboard');
    } else if (screen === 'connection') {
      if (selected === 0) {
        setPairing(true);
        action(() => app.session.start(true));
      } else if (selected === 1) action(() => app.session.reconnect());
      else if (selected === 2) go('confirm');
      else go('dashboard');
    } else if (screen === 'confirm') {
      const accepted = selected === 1;
      go('connection');
      if (accepted) action(() => app.session.logout());
    } else if (screen === 'settings') {
      const field = fields[selected];
      if (field) edit(String(app.config[field[0]]));
    }
  });

  if (qrFits)
    return (
      <Box flexDirection="column" alignItems="center" width={columns}>
        <Text bold>Vincular WhatsApp</Text>
        {qr.map((line, index) => (
          <Text key={index}>{line}</Text>
        ))}
        <Text dimColor wrap="truncate">
          Celular › Dispositivos conectados › Conectar dispositivo
        </Text>
        <Text dimColor>Esc Voltar · Q Sair</Text>
      </Box>
    );

  const compact = columns < 66 || rows < 24;
  const border = columns >= 26 && rows >= 12;
  const stats = app.operations.state.stats;
  const count = Math.max(1, rows - (screen === 'dashboard' ? (compact ? 11 : 17) : 10));
  const width = Math.min(86, columns);
  const label = app.session.ready ? (app.messages.running ? 'ATIVO' : 'PAUSADO') : 'EM ESPERA';
  const firstRun = app.session.issue?.code === 'loginRequired';
  const connection = firstRun ? 'SEM PAREAMENTO' : status;
  const divider = !compact && <Text color="gray">{'─'.repeat(width - 4)}</Text>;
  const averageSize = stats.stickers ? (stats.bytes / stats.stickers / 1000).toFixed(1) + ' kB' : '—';
  const averageTime = stats.stickers ? Math.round(stats.ms / stats.stickers) + ' ms' : '—';
  const total = stats.stickers + stats.failed;
  const success = total ? ((100 * stats.stickers) / total).toFixed(1) + '%' : '—';
  const metrics = [
    ['Figurinhas', stats.stickers],
    ['Animadas', stats.animated],
    ['Falhas', stats.failed],
    ['Sucesso', success],
  ] as const;
  const footer =
    notice ||
    (app.operations.storageFailed
      ? 'Histórico local inacessível.'
      : firstRun
        ? 'Enter em Conexão WhatsApp para vincular pelo QR Code.'
        : app.session.issue?.message);
  const start = Math.max(0, selected - count + 1);
  const title = {
    dashboard: 'Painel',
    connection: 'Conexão',
    settings: 'Configurações',
    activity: 'Atividade',
    diagnostics: 'Diagnóstico',
    confirm: 'Desvincular WhatsApp',
  }[screen];
  return (
    <Box
      flexDirection="column"
      borderStyle={border ? 'round' : undefined}
      borderColor="gray"
      paddingX={border ? 1 : 0}
      width={width}
    >
      <Box justifyContent="space-between">
        <Text bold>
          FIGBOT <Text dimColor>{title}</Text>
        </Text>
        <Text dimColor>v{version}</Text>
      </Box>
      {divider}
      {screen === 'dashboard' && (
        <>
          <Box justifyContent="space-between">
            <Text wrap="truncate">
              <Text color={status === 'CONNECTED' ? 'green' : status === 'ERROR' ? 'red' : undefined}>
                ● {connection}
              </Text>{' '}
              · {label}
            </Text>
            {!compact && <Text dimColor>{uptime(app.operations.started)}</Text>}
          </Box>
          <Text dimColor wrap="truncate">
            Self-chat only · {app.session.account}
            {compact ? ' · ' + uptime(app.operations.started) : ''}
          </Text>
          {divider}
          {compact ? (
            <Text wrap="truncate">
              {stats.stickers} figurinhas · {stats.animated} animadas · {stats.failed} falhas
            </Text>
          ) : (
            <Box>
              {metrics.map(([name, value]) => (
                <Box key={name} flexDirection="column" width="25%">
                  <Text dimColor>{name}</Text>
                  <Text bold>{value}</Text>
                </Box>
              ))}
            </Box>
          )}
          <Text wrap="truncate">
            Médias · {averageSize} · {averageTime} Fila · {app.messages.depth}
            {app.messages.busy ? ' + 1 em curso' : ''}
          </Text>
          {!compact && (
            <Text dimColor wrap="truncate">
              Remoção de fundo · {optional ? 'disponível' : 'opcional indisponível'}
            </Text>
          )}
          {app.messages.waiting && (
            <Text>
              Esperando mídia · {Math.max(0, Math.ceil((app.messages.waiting - Date.now()) / 1000))} s
            </Text>
          )}
          {divider}
        </>
      )}
      {screen === 'connection' && (
        <>
          <Text wrap="truncate">
            {status} · Conta {app.session.account}
          </Text>
          {qr && (
            <Text color="red" wrap="truncate">
              Amplie para {stripVTControlCharacters(qr[0] ?? '').length + 2} colunas × {qr.length + 3}{' '}
              linhas ou reduza a fonte.
            </Text>
          )}
        </>
      )}
      {screen === 'confirm' && (
        <Text wrap="truncate">Remover este dispositivo vinculado da sua conta?</Text>
      )}
      {options.slice(start, start + count).map((label, i) => (
        <Text
          key={start + i}
          bold={selected === start + i}
          dimColor={selected !== start + i}
          wrap="truncate"
        >
          {selected === start + i ? '› ' : '  '}
          {label}
        </Text>
      ))}
      {screen === 'dashboard' && !compact && (
        <>
          {divider}
          {!footer &&
            activity.slice(0, Math.max(1, Math.min(3, rows - 23))).map((item, index) => (
              <Text key={index} dimColor wrap="truncate">
                {eventLine(item)}
              </Text>
            ))}
        </>
      )}
      {screen === 'activity' &&
        (activity.length ? (
          activity.slice(start, start + count).map((item, i) => (
            <Text key={i} bold={selected === start + i} wrap="truncate">
              {eventLine(item)}
            </Text>
          ))
        ) : (
          <Text dimColor>Sem atividade registrada.</Text>
        ))}
      {screen === 'diagnostics' &&
        (diagnosis.length ? (
          diagnosis.slice(start, start + count).map(([name, value], i) => (
            <Text key={name} bold={selected === start + i} wrap="truncate">
              {name} · {value}
            </Text>
          ))
        ) : (
          <Text>Verificando ambiente…</Text>
        ))}
      {editing !== undefined && (
        <Text wrap="truncate">
          {fields[selected]?.[2]} · {editing}▏
        </Text>
      )}
      {footer && (notice || screen === 'dashboard' || screen === 'connection') && (
        <Text wrap="truncate">{footer}</Text>
      )}
      <Text dimColor wrap="truncate">
        {editing !== undefined
          ? 'Enter Salvar · Esc Cancelar'
          : `↑↓ Navegar · Enter Selecionar · Esc Voltar · Q Sair${screen === 'dashboard' ? ' · P Ativar/pausar' : screen === 'connection' ? ' · R Reconectar' : ''}`}
      </Text>
    </Box>
  );
}
