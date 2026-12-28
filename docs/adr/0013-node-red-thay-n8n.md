# 0013. Node-RED replaces n8n

- Status: Accepted. Supersedes [0006](0006-n8n-import.md).
- Date: 28/12/2026.

## Context

n8n uses the Sustainable Use License, which is not OSI-approved. DX-Desk needs only two authenticated webhooks, one
hello webhook and one 15-second timer; durability already lives in the PostgreSQL outbox.

## Decision

Run the official Node-RED image (Apache-2.0), pinned by `NODERED_VERSION`.

- `infra/nodered/start.mjs` validates the JSON in `config/doanh-nghiep/workflows/`, merges it and starts Node-RED.
  Git is the only source: `/data` is a tmpfs and every start reloads the workflows.
- The editor and Admin API are disabled. To edit visually, import a file into a separate local Node-RED, then export
  the tab back to Git.
- Webhook paths, the internal key and the API callbacks are unchanged, so the API contract does not change.
- Upstream failures return 502, which the outbox dispatcher retries. A malformed `event_id` returns 400.

## Consequences

- Three containers become one; the n8n database, its password and its encryption key disappear.
- There is no execution history UI. Use the outbox tables and container logs.
- Existing DX-Desk installations keep an unused `n8n` database until an administrator removes it. Mattermost now
  reads `MATTERMOST_DB_PASSWORD`: on an existing volume, set it to the old `N8N_DB_PASSWORD` value.

Verification: `node tools/testing/nodered-runtime.mjs` (real container, fake Keycloak/API).
