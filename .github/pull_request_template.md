## Purpose and scope

Describe the problem for players or developers. List affected modules or related issues.

## Verification

- [ ] Before committing, run `npm run check:identity` to verify the author and committer email addresses.
- [ ] Before pushing, run `npm run check:history` in a full clone. Remove invitation links, room codes, local paths and network captures.
- [ ] Describe sources, licensing and data handling changes when touching media, dependencies or player data.
- [ ] Describe what failed, what changed after the fix and which commands you ran.
- [ ] Review instructions, links and translation records in both languages and run `npm run check:docs`.
- [ ] Run `npm run verify` and explain skipped checks.
- [ ] For UI changes, include matching before and after views. For multiplayer, give client count, transport and reconnect results.

## Compatibility

Explain impacts on saves, room protocol, migrations, offline size or third-party licenses and how to roll back. Remove invites, credentials and network addresses from images and logs.

## Maintainers only

Verify the author and committer before merging. After merging, follow **Check merged pull requests** in **docs/en/OPEN_SOURCE.md**. Pipe the paginated JSON from `gh api --paginate --slurp` into `npm run check:pulls`. Do not log or upload the raw response.
