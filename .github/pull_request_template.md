## Purpose and scope

Describe the problem for players or developers. List affected modules or related issues.

## Verification

- [ ] Check history and identity with `npm run check:history`. Remove invitation links, room codes, local paths and network captures.
- [ ] Verify the merge identity before merging and check the hosted record with `npm run check:pulls` afterward. Keep the raw response private.
- [ ] Describe sources, licensing and data handling changes when touching media, dependencies or player data.
- [ ] Describe what failed, what changed after the fix and which commands you ran.
- [ ] Review instructions, links and translation records in both languages and run `npm run check:docs`.
- [ ] Run `npm run verify` and explain skipped checks.
- [ ] For UI changes, include matching before and after views. For multiplayer, give client count, transport and reconnect results.

## Compatibility

Explain impacts on saves, room protocol, migrations, offline size or third-party licenses and how to roll back. Remove invites, credentials and network addresses from images and logs.
