# Security and privacy

**English** · [简体中文](SECURITY.zh-CN.md)

## Report a security issue

Use private vulnerability reporting under **Security** if enabled, or contact a maintainer through an existing private channel. Keep details, account information and credentials out of public issues, discussions, pull requests and CI logs.

Include the affected commit, game mode, minimal reproduction steps, impact and expected behavior. Reproduce only in your own local rooms with fictional domains and temporary databases. Do not test against live rooms or other players. Maintenance targets the current main branch.

Use the issue form for ordinary gameplay bugs. If private reporting is unavailable and you have no private contact, request one and wait for a secure channel before sharing reproduction material. Keep vulnerability details and personal email addresses off public forms. See [saves and multiplayer privacy](docs/en/PRIVACY.md) for player data and how to leave.

## Containment and cleanup

- Remove invite links, room codes, session tickets, network addresses, connection negotiation data, full saves and credentials before sharing. Reproduce with minimal synthetic data. Workflows should report only steps, locations and counts. Keep raw scan reports and request bodies out of uploads.
- If a real credential enters the repository, have an authorized operator revoke or rotate it first. Then review logs, builds, branches and older attachments. Deleting a credential from the current file leaves copies in Git history. Obtain separate confirmation before rewriting history, deleting records or changing visibility.
- Online rooms sync over the host site’s HTTPS endpoint by default. Only players who opt into direct connections use external STUN. See [connection privacy](docs/en/ONLINE.md#direct-connections-and-privacy). Run the LAN server on trusted networks. A locally opened game file also supports loopback. The LAN server accepts the offline file’s opaque origin only on the local IPv4 loopback connection. For other devices, open the game page served by the LAN host.
- Operators manage their own databases, backups, routes and keys. Limit administrative access, the fields you log and how long you keep them. Players should receive only the game, never administrative credentials or database access.

Read the [open source checklist](docs/en/OPEN_SOURCE.md) before committing.
