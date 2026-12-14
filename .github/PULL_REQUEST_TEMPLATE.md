## Summary

<!-- Briefly describe what this pull request changes. -->

## Motivation

<!-- Explain why this change is needed and link any related issues. -->

## Testing

- [ ] `npm run format:check`
- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`

<!-- Describe any additional manual or PTY tests performed. Note clearly if real WhatsApp device testing was or was not run. -->

## Compatibility Impact

<!-- Does this affect CLI flags, configuration schema, XDG storage layout, Node.js requirements, or existing sessions? -->

## Security & Scope Checklist

- [ ] Preserves strict self-chat isolation (`SelfChatGuard`, fail-closed identity resolution, pre-send revalidation).
- [ ] Does not introduce third-party chat/group automation, external media APIs, or telemetry.
- [ ] Contains no credentials, session files, QR codes, JIDs/LIDs, phone numbers, or private media.
- [ ] All tests use synthetic media, mock sockets, and temporary directories.
