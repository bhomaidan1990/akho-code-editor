# akho-code-editor

Monaco code editor workbench for Akho, running in the browser.
Split from bhomaidan1990/akho `frontend/editor` with history preserved.
No shared package, no Electron, no LSP, no computer control.

## Run with Docker

The image serves the static editor on port 3001. In the Akho stack,
Caddy is the single browser ingress and routes `/api/` and `/ws` directly
to the backend, `/chat/` to the chat frontend, and `/` here to the editor.
The editor container does not hold or inject backend credentials.

```bash
docker build -t akho-code-editor .
docker run --rm -p 3001:3001 akho-code-editor
```

For standalone development, point the app at a trusted local reverse
proxy that injects backend credentials server-side. Browser code does not
accept, store, or send backend tokens. Do not expose the editor container
directly on an untrusted network.

## Run locally

```bash
npm ci
npm run build
npm start
```

## Backend contract

Built against akho-backend PR2 `71cc96a` (compose integration, editor
endpoints) and PR3 `33f9db1` (plugins pin, no editor contract change):
`GET /api/capabilities`, `GET /api/workspaces`, `POST /api/workspaces`,
`GET /api/workspaces/:id/files`, `GET|PUT|PATCH|DELETE
/api/workspaces/:id/file`, `GET /api/workspaces/:id/binary` (image/PDF
base64), `POST /api/workspaces/:id/git`, shell argv
`POST .../shell/argv` plus poll `GET .../shell/:runId` and
`POST .../shell/cancel`, `GET /api/ssh/status`,
`POST /api/ssh/connect`, and the `WS /ws?workspace=<id>` envelope
protocol (`contracts/protocol.json` in akho-backend).

Implemented in `hostApi.ts`: workspace list/register/activate, file
list/read/write/create/rename/delete, image and PDF preview through the
binary endpoint (png, jpg, jpeg, gif, webp, pdf; other image extensions
surface the backend 415), client-side workspace search, autocomplete and
chat/plan/review events over the WebSocket envelope, embedded chat
(`/chat/` iframe, backend token injected by the Caddy gateway,
never in the iframe URL or browser storage), provider settings via the
backend `config/listCustomProviderModels`,
`config/addCustomProviderModel`, `config/updateCustomProviderModel`,
`config/removeCustomProviderModel`, and `config/testCustomProvider`
messages, Ollama status probed through `config/testCustomProvider`
against the configured Ollama `/v1` models endpoint, the git panel for
local actions (`state`, `diff`, `commitDiff`, `stage`, `unstage`,
`stageHunk`, `unstageHunk`, `commit`, `switchBranch`), and the shell
panel in argv mode with cancel. Provider API keys are refused in the
editor: akho-backend has no secret-store endpoint and rejects plaintext
keys, so keys belong in backend environment secret references. The
Ollama address saved in Settings is the editor-local probe address;
backend `OLLAMA_URL` controls chat models.

Deferred by akho-backend capability contract, surfaced in the UI with
the backend reason and changing or running nothing: destructive and
network git actions (discard, delete untracked, discard hunk, fetch,
pull, push, stash), raw shell, and SSH tunnel status/connect (SSH stays
host-side, use a tunnel that ends on loopback). The editor checks
`GET /api/capabilities` before deferred git, raw shell, and SSH
provider actions, and also maps a backend `501` capability response to
the same message if capabilities are unavailable. The editor image is a static asset server and has no backend credential
or API proxy. Caddy injects the token only on backend-bound requests; the
browser never receives it. Anyone who can reach the gateway can use the
proxied backend, so keep the published gateway and frontend compatibility
ports bound to loopback or a trusted network (Compose does this).

## Test

```bash
npm run tsc:check
npm test
npm run build
```
