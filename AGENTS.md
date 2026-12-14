# FigBot

Aplicação pessoal de terminal em TypeScript estrito, ESM e Node 24 LTS. A CLI e a TUI compartilham o ciclo de vida em `src/app.ts`. Os motores em `src/stickers/` e o parser em `src/commands/` devem funcionar sem uma conta WhatsApp. Mantenha as APIs de transporte em `src/whatsapp/`.

## Invariantes

- Antes de acessar conteúdo, exija `fromMe === true`, destinatário próprio comprovado e concordância de todos os participantes e identificadores alternativos presentes. A única autoridade é `SelfChatGuard`. Resolva PN/LID a partir da identidade autenticada ou mapeamento local recíproco. Não aprenda identidade com uma mensagem recebida.
- Descarte origens incertas, grupos, broadcasts, canais, status, edições, protocolos, histórico e mídias de visualização única. Jamais baixe mídia de terceiros. Toda resposta passa pela revalidação imediatamente antes de `sendMessage`, incluindo ajuda, erro e diagnóstico.
- Preserve o processamento de todos os itens de lotes novos, a fila limitada, o cancelamento na pausa, a proteção de geração do socket e a deduplicação de entradas e saídas. Não repita automaticamente envios incertos. Mantenha uma conexão e uma intenção por sessão.
- Nunca grave conversas, imagens privadas, QR, tokens, chaves ou JIDs em logs, testes, documentação ou Git. Chaves ficam apenas no armazenamento privado XDG. Preserve umask, permissões, gravação atômica, serialização de atualizações e travas entre processos. Encerrar é diferente de desvincular.
- Não adicione destino configurável, APIs externas de mídia, telemetria, navegador, servidor, shell remoto, campanhas, mecanismos de evasão ou automações de grupo. Subprocessos recebem listas de argumentos controlados e limites de tempo e saída. Modelos permanecem opcionais e isolados.

## Mudanças e validação

Use interfaces tipadas nas fronteiras, Zod na configuração, erros públicos controlados e nomes descritivos. Prefira funções pequenas e módulos existentes. Evite novos pacotes quando as APIs instaladas atendem. Ao alterar o pipeline, preserve alpha, orientação, proporção e as validações finais depois do EXIF. Cada tentativa de compressão parte dos pixels ou da fonte original.

```sh
npm ci --ignore-scripts
npm run format
npm run lint
npm run typecheck
npm test
npm run build
npm audit
npm audit --omit=dev
```

Testes devem usar mídia sintética e pastas temporárias. Use sockets simulados e valide tanto as respostas quanto a ausência de acesso a conteúdo, download, processamento e envio nos casos rejeitados. Cubra falha parcial, cancelamento, concorrência e reconexões. Verifique a TUI em PTY, o lançador fora do repositório e o checklist do README no dispositivo do proprietário quando disponível. Nunca declare pareamento real com base em mock ou apenas na geração de QR.

## Atualização do Baileys

1. Consulte [releases](https://github.com/WhiskeySockets/Baileys/releases), [segurança](https://github.com/WhiskeySockets/Baileys/security), [migração](https://baileys.wiki/migration/v7) e [autenticação](https://baileys.wiki/authentication/session-management). Confirme o pacote oficial e os requisitos de Node no npm.
2. Fixe a versão exata de `@whiskeysockets/baileys`, confira o lockfile e leia os tipos e o código da versão instalada. Revise `creds.update`, novos tipos de SignalKeyStore, BufferJSON, filtros, modos de reconexão, mapeamentos PN/LID e campos de citação. Mantenha a exclusão deliberada de segredos de mensagens.
3. Teste persistência e restauração com dados sintéticos, QR, lotes, echoes, logout, revogação, listeners e payloads nativos. Em mudança de formato, valide migração e recuperação antes de substituir dados. Não descarte credenciais válidas por erro de leitura.
4. Rode a suíte, auditorias e build. Separe os resultados locais do teste manual com o telefone. Instalação do serviço systemd e download permanente do modelo dependem de opção explícita do proprietário.
