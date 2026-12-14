# FigBot — Launch & Portfolio Kit

Materials prepared for announcing FigBot on LinkedIn, describing it on portfolios/resumes, and recording a short product demo. All copy reflects verified functionality without invented metrics.

---

## 1. LinkedIn Post (Português — Versão Curta)

Criei o **FigBot** para resolver um incômodo simples do dia a dia: transformar fotos, GIFs e vídeos curtos em figurinhas do WhatsApp sem precisar instalar apps duvidosos ou enviar minhas imagens para serviços de terceiros.

A ideia foi direta: transformar o próprio chat **Mensagem para você mesmo** em um estúdio local de figurinhas, rodando direto no terminal.

Como funciona:
- Você roda `figbot` no terminal e pareia sua conta via QR Code.
- Envia uma imagem ou vídeo no seu self-chat com `!fig` (ou `!fig crop`, `!fig hd`, `!fig gif`, `!fig rm`).
- Todo o processamento acontece localmente na sua máquina (Sharp, FFmpeg e remoção de fundo opcional em CPU com U²-NetP), e a figurinha volta pronta no próprio chat.

O projeto agora está disponível como open source sob licença MIT — pensado para ser simples de instalar, isolado apenas no seu self-chat e fácil de estudar ou estender.

Repositório: https://github.com/fezin999/figbot

*(Aviso: o FigBot usa uma integração não oficial via Baileys e é voltado exclusivamente para uso pessoal no próprio self-chat.)*

#opensource #typescript #nodejs #cli #linux

---

## 2. LinkedIn Post (Português — Versão Mais Técnica)

Resolvi abrir o código do **FigBot**, um bot pessoal de figurinhas para WhatsApp com interface de terminal (TUI) e processamento 100% local.

O projeto nasceu de uma necessidade prática: criar figurinhas estáticas e animadas diretamente no meu self-chat do WhatsApp, sem subir fotos privadas para servidores externos e sem automação de navegador.

Algumas decisões técnicas que guiaram a implementação em TypeScript + Node.js:

- **Isolamento estrito de self-chat (`SelfChatGuard`):** a autorização não depende apenas de `fromMe`. Ela valida o destino PN/LID da própria conta autenticada, exige mapeamento local recíproco (`useUSync: false`), descarta grupos/canais/terceiros antes mesmo de ler o conteúdo da mensagem e revalida o destino imediatamente antes de cada `sendMessage`.
- **Pipeline local de mídia:** imagens passam por `sharp` (orientação EXIF, sRGB, transparência preservada, padding transparente 512×512 e busca binária adaptativa para caber nos 100 kB do WhatsApp com metadados EXIF de pack/autor). Animações usam `ffmpeg`/`ffprobe` (`libwebp_anim`, até 10s e 500 kB) com redução progressiva de FPS/qualidade.
- **Remoção de fundo opcional e isolada:** `figbot setup background-removal` provisiona um `venv` Python privado com `onnxruntime` em CPU e baixa o modelo `U²-NetP` (Apache-2.0) conferindo SHA-256 antes do uso.
- **Higiene de armazenamento e concorrência:** dados separados do código seguindo XDG (`0700`/`0600`), gravação atômica com `fsync` + `rename`, travas entre processos via `flock`, fila limitada com cancelamento na pausa e deduplicação por hash SHA-256.
- **Interface de terminal:** construída com Ink e React, compartilhando o mesmo ciclo de vida da CLI (`figbot run`, `figbot doctor`, `figbot config`, etc.).

O projeto está publicado sob licença MIT para quem quiser usar, inspecionar a arquitetura ou contribuir:
https://github.com/fezin999/figbot

*(Nota: a integração usa `@whiskeysockets/baileys`, um cliente não oficial do WhatsApp Web, exclusivamente para uso pessoal no self-chat.)*

#opensource #typescript #nodejs #softwareengineering #linux #cli

---

## 3. Descrições para Portfólio, Currículo, LinkedIn Projects e GitHub

### GitHub Repository Description (EN)

A local-first WhatsApp sticker bot with a terminal UI. Create stickers directly from your self-chat, without external media processing services.

### LinkedIn Projects / Portfolio (EN — 2–3 sentences)

FigBot is an open source, local-first WhatsApp sticker bot with an interactive terminal UI built in TypeScript, Node.js, Ink/React, Sharp, and FFmpeg. It turns a user's personal WhatsApp self-chat into a private sticker pipeline—supporting static and animated WebP stickers, adaptive compression, optional local CPU background removal (U²-NetP), and strict fail-closed self-chat isolation without external media APIs.

### LinkedIn Projects / Portfólio / Currículo (PT-BR — 2–3 frases)

FigBot é um bot open source e local-first de figurinhas para WhatsApp com interface interativa de terminal, desenvolvido em TypeScript, Node.js, Ink/React, Sharp e FFmpeg. Ele transforma o self-chat pessoal em um pipeline local de criação de figurinhas estáticas e animadas em WebP, com compressão adaptativa, remoção de fundo opcional em CPU (U²-NetP), armazenamento privado seguindo XDG e isolamento estrito ao self-chat, sem serviços externos de processamento de mídia.

---

## 4. Roteiro de Demonstração em Vídeo / GIF (20–30 segundos)

**Preparação (antes de gravar):**
- Já esteja autenticado previamente — **nunca** grave a geração ou exibição de um QR Code real.
- Configure `author` para `FigBot` (`figbot config set author "FigBot"`) para evitar exibir nomes pessoais.
- Prepare uma imagem sintética ou arte original (sem fotos pessoais ou de terceiros) no celular.
- Use uma janela de terminal limpa ao lado de uma captura recortada/sanitizada do self-chat (ou alterne entre terminal e celular).

**Roteiro cena a cena:**

1. **0:00 – 0:05 | Abrir o FigBot**
   - No terminal limpo, digite `figbot` e pressione Enter.
   - O painel TUI abre já restaurando a sessão e exibe `● CONNECTED · ATIVO` e `Self-chat only · ••••XXXX`.
2. **0:05 – 0:12 | Enviar pedido no self-chat**
   - No self-chat (**Mensagem para você mesmo**), envie a imagem de teste com a legenda `!fig`.
3. **0:12 – 0:18 | Processamento local e resposta**
   - A figurinha WebP de 512 × 512 (com transparência preservada) aparece imediatamente como resposta no self-chat.
4. **0:18 – 0:24 | Evento no terminal**
   - Foque novamente no painel do FigBot mostrando o contador incrementado (`Figurinhas: 1`), o evento recente `OK · figurinha · WebP · XX.X kB · XXX ms` e o menu rápido.
5. **0:24 – 0:28 | Encerramento limpo**
   - Pressione `Q` para encerrar o FigBot com segurança (sem desvincular) ou finalize com um frame curto exibindo o comando `figbot` e o link `github.com/fezin999/figbot`.
