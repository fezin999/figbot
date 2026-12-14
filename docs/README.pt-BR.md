<p align="center">
  <img src="../assets/logo.svg" alt="Logo do FigBot" width="84" height="84" />
</p>

<h1 align="center">FigBot</h1>

<p align="center">
  <strong>Transforme o seu chat consigo mesmo no WhatsApp em um estúdio de figurinhas.</strong>
</p>

<p align="center">
  Um bot local de figurinhas para WhatsApp, com interface de terminal e processamento de mídias diretamente no seu computador.
</p>

<p align="center">
  <a href="../README.md">English</a> · Português (BR)
</p>

<p align="center">
  <a href="https://github.com/fezin999/figbot/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/fezin999/figbot/ci.yml?branch=main&style=flat-square&label=CI" alt="CI" /></a>
  <a href="https://github.com/fezin999/figbot/releases/latest"><img src="https://img.shields.io/github/v/release/fezin999/figbot?style=flat-square&color=111111" alt="Última Release" /></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-MIT-111111?style=flat-square" alt="Licença: MIT" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D24-111111?style=flat-square" alt="Node.js >= 24" />
  <img src="https://img.shields.io/badge/platform-Linux-111111?style=flat-square" alt="Plataforma: Linux" />
</p>

---

## Visão geral

O FigBot roda localmente no seu terminal e se conecta à sua conta pessoal do WhatsApp como dispositivo vinculado. Ao enviar uma foto, GIF ou vídeo curto para **Mensagem para você mesmo** com `!fig`, o FigBot converte o arquivo localmente em uma figurinha WebP nativa de 512 × 512 e responde no próprio self-chat.

Sem navegador, sem APIs externas de mídia, sem servidor remoto e sem acesso a conversas de terceiros.

> **Demonstração visual:** O guia e os espaços para capturas sanitizadas estão em [assets/screenshots/README.md](../assets/screenshots/README.md).

## Funcionalidades

- **Isolamento estrito ao self-chat:** O `SelfChatGuard` autoriza apenas mensagens da sua própria conta (`fromMe === true`) enviadas para o seu próprio PN/LID verificado. Grupos, contatos, canais, comunidades, broadcasts, status, edições e mídias de visualização única são descartados antes da leitura de conteúdo ou download.
- **Interface de terminal interativa (TUI):** Construída com Ink e React — acompanhe o status da conexão, ative ou pause o processamento, veja estatísticas e atividade recente, edite configurações, rode diagnósticos e faça pareamento por QR Code no terminal.
- **Sessão local persistente:** Autentique uma vez por QR Code (modo padrão ou compacto com meio bloco) e restaure a sessão automaticamente nas próximas execuções. Fechar o programa não desvincula o aparelho.
- **Figurinhas estáticas (`sharp`):** Suporta JPEG, PNG e WebP estático (inclusive imagens enviadas como documento). Aplica orientação EXIF, normaliza para sRGB, preserva transparência alpha, adiciona preenchimento transparente em 512 × 512 (ou recorte central com `crop`) e usa compressão WebP adaptativa dentro do limite de 100 kB do WhatsApp.
- **Figurinhas animadas (`ffmpeg` / `ffprobe`):** Converte GIF, MP4 e WebP animado em figurinhas WebP em loop de 512 × 512 (até 10 segundos e 500 kB), com redução progressiva de FPS/qualidade e aviso quando há corte de duração.
- **Remoção de fundo local opcional (`!fig rm`):** Executa `U²-NetP` localmente em CPU em um ambiente virtual Python isolado (`figbot setup background-removal`), com validação SHA-256 do modelo.
- **Metadados de pack configuráveis:** Injeta nome do pacote e autor (`pack` e `author`) no EXIF do WebP sem desenhar texto sobre a imagem.
- **Operação resiliente:** Fila limitada, cancelamento na pausa, deduplicação por hash SHA-256 (janela de 24 horas), reconexão com backoff exponencial e jitter, trava entre processos via `flock` e armazenamento privado seguindo XDG (`0700`/`0600`).

## Como funciona

1. Você executa `figbot` no terminal e vincula sua conta do WhatsApp escaneando o QR Code exibido.
2. O FigBot escuta apenas lotes `notify` novos após a sincronização inicial e descarta tudo que não pertence ao seu self-chat autenticado.
3. Pedidos `!fig` válidos (na legenda da mídia, em resposta a uma mídia anterior do self-chat ou seguidos pela mídia dentro da janela de espera) entram em uma fila local limitada.
4. A mídia é baixada diretamente da CDN do WhatsApp com limites rígidos de tamanho, processada localmente via `sharp` ou `ffmpeg` (e opcionalmente `U²-NetP`), validada nos limites do WhatsApp e enviada de volta como figurinha nativa no seu self-chat.

## Instalação

### Requisitos

- **Node.js `>= 24`** e **npm**
- **`flock`** (`util-linux`, presente por padrão na maioria das distribuições Linux)
- **FFmpeg** (com `libwebp_anim`) e **FFprobe** — opcionais, necessários para figurinhas animadas (`!fig gif`)
- **Python 3** (com `venv`) e **`curl`** — opcionais, necessários apenas para `figbot setup background-removal`

### Opção 1: Instalar via npm (quando publicado)

```bash
npm install -g figbot
figbot doctor
figbot
```

> Se `npm install -g` falhar com erro `EACCES`, não use `sudo`. Configure um prefixo global do seu usuário — consulte [troubleshooting.md](troubleshooting.md).

### Opção 2: Instalar a partir do GitHub

```bash
git clone https://github.com/fezin999/figbot.git
cd figbot
npm ci --ignore-scripts
npm run build
npm link
figbot doctor
figbot
```

### Opção 3: Instalador de usuário para Linux (Arch Linux e distribuições compatíveis)

Instala um runtime isolado em `~/.local/lib/figbot/` e o lançador em `~/.local/bin/figbot`, sem alterar arquivos de shell e sem exigir `sudo`:

```bash
git clone https://github.com/fezin999/figbot.git
cd figbot
./scripts/install.sh
figbot doctor
figbot
```

Para desinstalar depois (preservando sessão e configurações XDG por padrão):

```bash
./scripts/uninstall.sh
```

Para remover também os dados XDG (com confirmação explícita `apagar`), execute `./scripts/uninstall.sh --purge`. Antes de apagar a sessão local, execute `figbot logout` caso queira desvincular o dispositivo no WhatsApp.

### Serviço `systemd` de usuário (opcional, Linux)

Faça o pareamento interativo primeiro (`figbot login`), feche a TUI, mantenha `autoStart` como `true` e instale a unit:

```bash
install -Dm644 scripts/figbot.service ~/.config/systemd/user/figbot.service
systemctl --user daemon-reload
systemctl --user start figbot
systemctl --user status figbot
```

O serviço executa `figbot run` e compartilha a trava de sessão com a TUI. Pare o serviço (`systemctl --user stop figbot`) antes de abrir o painel interativo.

## Início rápido

1. Instale o FigBot por um dos métodos acima.
2. Execute `figbot` em um terminal interativo (ou `figbot login` para ir direto ao pareamento).
3. Selecione **Conexão WhatsApp** para gerar o QR Code.
4. No celular, abra **WhatsApp -> Dispositivos conectados -> Conectar dispositivo**.
5. Escaneie o QR Code exibido no terminal.
6. Aguarde o painel exibir **CONNECTED · ATIVO**.
7. Abra o chat **Mensagem para você mesmo** no WhatsApp e envie uma imagem com a legenda `!fig`.
8. Receba a figurinha gerada como resposta no próprio self-chat.

Para sair sem desvincular o aparelho, pressione `Q` ou `Ctrl+C`. Para desvincular explicitamente, use **Conexão WhatsApp -> Desvincular sessão** ou execute `figbot logout`.

## Comandos disponíveis

### Comandos no self-chat do WhatsApp

| Comando | Resultado |
| --- | --- |
| `!fig` | Converte a imagem para 512 × 512 preservando proporção e transparência |
| `!fig crop` | Preenche o quadrado 512 × 512 com recorte central proporcional |
| `!fig hd` | Prioriza maior qualidade WebP dentro do limite de tamanho |
| `!fig rm` | Remove o fundo localmente em CPU (requer `figbot setup background-removal`) |
| `!fig rm hd` | Combina remoção de fundo local com maior qualidade |
| `!fig gif` | Converte GIF, MP4 ou WebP animado (até 10s, em loop); aceita `crop` e `hd` |
| `!ping` | Mostra tempo de atividade e tamanho da fila |
| `!help` | Exibe resumo dos comandos |
| `!cancel` | Cancela uma espera ativa pela próxima mídia |

Observações:
- Os comandos funcionam na **legenda da mídia**, em **resposta a uma mídia anterior do self-chat** ou como **mensagem de texto seguida pela mídia** (dentro de `pendingSeconds`, padrão de 60s).
- Maiúsculas e espaços extras são aceitos. O comando deve ocupar a mensagem ou legenda inteira. As opções podem mudar de ordem; `gif` e `rm` não podem ser combinados.
- Fotos enviadas avulsas fora de uma espera ativa são ignoradas.

### Comandos no terminal (CLI)

| Comando | Ação |
| --- | --- |
| `figbot` | Abre o painel TUI interativo (equivale a `run` sem TTY ou com `TERM=dumb`) |
| `figbot run` | Executa em primeiro plano com logs estruturados Pino usando sessão existente |
| `figbot login` | Abre diretamente o pareamento interativo por QR |
| `figbot logout` | Desvincula o dispositivo no WhatsApp após confirmação |
| `figbot doctor` | Verifica dependências, permissões, armazenamento local, sessão e acesso HTTPS |
| `figbot config` | Abre a tela de configurações (ou lista JSON se a saída for redirecionada) |
| `figbot config list` | Exibe as configurações efetivas em JSON |
| `figbot config set CHAVE VALOR` | Altera uma configuração com o bot fechado |
| `figbot stats` | Exibe estatísticas acumuladas em JSON |
| `figbot logs` | Exibe atividade operacional recente (até 120 eventos) em JSON |
| `figbot setup background-removal` | Instala o ambiente Python opcional com `U²-NetP` em CPU |
| `figbot --help` / `-h` | Exibe ajuda da CLI |
| `figbot --version` / `-v` | Exibe a versão do FigBot |

### Atalhos na TUI

- `↑` / `↓` — Navegar entre itens e listas
- `Enter` — Selecionar item ou salvar campo em edição
- `Esc` — Voltar ou cancelar edição
- `P` — Pausar ou ativar processamento (no Painel)
- `R` — Reconectar sessão (na tela Conexão)
- `Q` / `Ctrl+C` — Sair com segurança sem desvincular

## Configurações

O FigBot funciona imediatamente com os padrões e não exige arquivo `.env`. As alterações são salvas em `$XDG_CONFIG_HOME/figbot/config.json` (fallback: `~/.config/figbot/config.json`) com validação estrita via Zod (chaves desconhecidas são rejeitadas).

Exemplo:

```bash
figbot config set author "Seu Nome"
figbot config set pendingSeconds 90
figbot config set prefix "#"
```

| Chave | Padrão | Valores aceitos |
| --- | --- | --- |
| `prefix` | `!` | 1 a 4 sinais entre `!#$%&*+.?@^~` |
| `pack` | `FigBot` | 1 a 64 caracteres sem controle |
| `author` | `FigBot` | 1 a 64 caracteres sem controle |
| `fit` | `contain` | `contain`, `crop` |
| `quality` | `84` | Inteiro de `50` a `95` |
| `imageMB` | `20` | Inteiro de `1` a `20` (MB decimais) |
| `videoMB` | `30` | Inteiro de `1` a `30` (MB decimais) |
| `megapixels` | `24` | Inteiro de `1` a `40` (vídeos também limitados a 8,5 MP) |
| `timeoutSeconds` | `60` | Inteiro de `5` a `180` |
| `queue` | `10` | Inteiro de `1` a `10` (uma conversão por vez) |
| `pendingSeconds` | `60` | Inteiro de `5` a `300` |
| `reconnect` | `true` | `true`, `false` |
| `autoStart` | `true` | `true`, `false` |
| `logLevel` | `info` | `debug`, `info`, `warn` |

## Plataformas suportadas

| Plataforma | Situação | Observações |
| --- | --- | --- |
| **Arch Linux (`x86_64`)** | Testada | Validada com Node.js 24 LTS e 26, `util-linux` (`flock`), FFmpeg (`libwebp_anim`) e uso real no WhatsApp. |
| **Ubuntu / Debian / Fedora / outras distros Linux** | Suportada | Compatível com Node.js `>= 24`, `util-linux` (`flock`) e FFmpeg/FFprobe opcionais. |
| **macOS** | Experimental / Não testada | Não testada em hardware macOS; requer instalar um binário `flock` compatível separadamente. |
| **Windows** | Não suportada | Depende de `umask`, permissões POSIX (`0700`/`0600`) e `flock`. |

## Arquitetura

`src/main.ts` controla a CLI e a interface Ink/React, enquanto `src/app.ts` coordena o ciclo de vida compartilhado entre a TUI e o modo `run`. O parser de comandos (`src/commands/`) e os motores de figurinha (`src/stickers/`) funcionam de forma independente da camada WhatsApp (`src/whatsapp/`), permitindo testes locais completos com mídia sintética e sockets simulados.

Consulte [architecture.md](architecture.md) para o diagrama Mermaid e detalhes técnicos completos.

## Privacidade e segurança

- **Processamento 100% local:** Decodificação, redimensionamento, compressão WebP, transcodificação FFmpeg e remoção de fundo opcional (`U²-NetP`) acontecem exclusivamente na sua máquina. Não há APIs externas de mídia nem telemetria.
- **Autorização estrita de self-chat (`SelfChatGuard`):** A verificação não depende apenas de `fromMe`. Ela exige destino próprio comprovado (PN/LID) e concordância de todos os participantes e identificadores alternativos presentes, falhando de forma fechada quando a identidade não pode ser confirmada. Toda resposta revalida a sessão e o destino imediatamente antes de `sendMessage`.
- **Transparência sobre sessão vinculada:** Como o Baileys opera como dispositivo vinculado do WhatsApp, os servidores do WhatsApp podem entregar eventos técnicos ou de outras conversas ao socket. O FigBot mantém o logger do Baileys silencioso, desativa sincronização de histórico, filtra JIDs, exclui chaves `message-secret` da persistência e descarta conversas externas antes de acessar conteúdo ou baixar qualquer mídia.
- **Armazenamento XDG isolado:** Todos os dados do usuário ficam fora do repositório, com `umask 0077`, diretórios `0700`, arquivos `0600`, gravação atômica (`fsync` + `rename`) e travas entre processos:
  - `$XDG_CONFIG_HOME/figbot/config.json` (`~/.config/figbot/`)
  - `$XDG_DATA_HOME/figbot/session.json` (`~/.local/share/figbot/`) — trate como credencial da conta
  - `$XDG_STATE_HOME/figbot/operations.json`, `recent.json` (`~/.local/state/figbot/`) — apenas metadados operacionais; sem textos do chat, fotos, QR ou tokens
  - `$XDG_CACHE_HOME/figbot/` (`~/.cache/figbot/`) — diretórios temporários de animação removidos ao concluir

Consulte [SECURITY.md](../SECURITY.md) para política de reporte de vulnerabilidades e cuidados com credenciais.

## Diagnóstico e solução de problemas

Execute `figbot doctor` para verificar dependências, permissões, integridade dos arquivos locais e conectividade HTTPS. Consulte [troubleshooting.md](troubleshooting.md) para soluções detalhadas.

## Contribuindo

Contribuições alinhadas ao escopo pessoal, local-first e exclusivo de self-chat são bem-vindas. Leia [CONTRIBUTING.md](../CONTRIBUTING.md) e [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) antes de abrir issues ou pull requests.

## Licença

O FigBot é distribuído sob a [Licença MIT](../LICENSE).

A licença MIT se aplica ao código deste repositório e não altera as licenças das dependências de terceiros (incluindo `sharp` sob Apache-2.0 com binários `libvips` sob LGPL-3.0-or-later, `@whiskeysockets/baileys` sob MIT e o modelo opcional `U²-NetP` sob Apache-2.0).

## Aviso legal (Disclaimer)

O FigBot é um projeto open source independente e **não** é afiliado, patrocinado, endossado ou aprovado pelo WhatsApp ou pela Meta.

Ele utiliza [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys), um cliente **não oficial** do WhatsApp Web. Mudanças na plataforma podem interromper o funcionamento a qualquer momento, e o uso de clientes não oficiais pode levar a avisos, limitações ou restrições de conta. O FigBot destina-se exclusivamente à criação pessoal de figurinhas no seu próprio self-chat; utilize por sua conta e risco e em conformidade com os termos aplicáveis.
