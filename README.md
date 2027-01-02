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

The editor is a browser UI client of akho-backend. Planning, routing,
scheduling, persistence and execution authority stay in the backend.
All backend HTTP and WebSocket access is contained in `hostApi.ts`;
no other source file references `/api/` endpoints.

Endpoints used: `GET /api/capabilities`, `GET|POST /api/workspaces`
plus activate and delete variants, `GET /api/folders?path=...`,
`GET /api/workspaces/:id/files`, `GET|PUT|PATCH|DELETE
/api/workspaces/:id/file`, image and PDF preview through the binary
endpoint, `POST /api/workspaces/:id/git`, shell argv
`POST .../shell/argv` plus poll `GET .../shell/:runId` and cancel,
`GET /api/ssh/status`, `POST /api/ssh/connect`, `GET /api/logs`,
`GET /api/tools-status`, `GET /api/secrets`, and the
`WS /ws?workspace=<id>` envelope protocol for chat, plan, review,
autocomplete and file-change events. Embedded chat is the `/chat/`
iframe; the Caddy gateway injects the backend token server-side,
never in the iframe URL or browser storage.

Local inference is LlamaRack (llama.cpp) by default, including SSH
model servers on the configured remote port (8888 by default).
Ollama is explicit legacy only: its Settings options stay hidden
unless the legacy toggle is enabled or an existing explicit Ollama
configuration is being edited, and `/api/ollama/parallel` is used
only in that legacy path. Provider API keys are refused in the
editor; keys belong in backend environment secret references.

Deferred by backend capability contract, surfaced in the UI with the
backend reason and changing or running nothing: destructive and
network git actions (discard, delete untracked, discard hunk, fetch,
pull, push, stash) and raw shell. The editor checks
`GET /api/capabilities` before deferred actions and also maps a
backend `501` capability response to the same message if
capabilities are unavailable. The editor image is a static asset
server and has no backend credential or API proxy. Caddy injects
the token only on backend-bound requests; the browser never
receives it. Anyone who can reach the gateway can use the proxied
backend, so keep the published gateway and frontend compatibility
ports bound to loopback or a trusted network (Compose does this).

## Scripts

- `scripts/build.mjs`: build tooling, esbuild bundle into `dist/`.
- `scripts/serve-dist.mjs`: runtime static server for `dist/`
  in standalone development (`npm start`). The Docker image serves
  the same `dist/` through nginx instead.
- `scripts/check-design-conformance.mjs`: CI design gate
  (`npm run design:check`), not build tooling.

## Test

```bash
npm run tsc:check
npm test
npm run build
```

Unit tests are discovered automatically from root `*.test.ts`
files by the Node test runner; adding a test file needs no
`package.json` edit.
