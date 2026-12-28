# akho-code-editor

Monaco code editor workbench for Akho, running in the browser.
Split from bhomaidan1990/akho `frontend/editor` with history preserved.
No shared package, no Electron, no LSP, no computer control.

## Run with Docker

The image serves the static editor on port 3001 and proxies `/api/` and
`/ws` to a compose service named `backend` (akho-backend) on port 8080.

```bash
docker build -t akho-code-editor .
docker run --rm -p 3001:3001 akho-code-editor
```

Open http://127.0.0.1:3001. In compose, the editor nginx injects the
backend token server-side. Without a backend proxy, pass
`?backend=http://127.0.0.1:8080` once; the backend URL is kept in
local storage and a token, if entered, only in session storage.

## Run locally

```bash
npm ci
npm run build
npm start
```

## Backend contract

Built against akho-backend `devel` f7c17ee: `GET /api/workspaces`,
`POST /api/workspaces`, `GET /api/workspaces/:id/files`,
`GET|PUT /api/workspaces/:id/file`, and the `WS /ws?workspace=<id>`
envelope protocol (`contracts/protocol.json` in akho-backend).

Implemented in `hostApi.ts`: workspace list/register/activate, file
list/read/write/create, client-side workspace search, autocomplete and
chat/plan/review events over the WebSocket envelope, embedded chat
(`/chat/` iframe, token injected server-side by the editor nginx proxy,
never in the iframe URL or browser storage), provider settings via the
backend `config/listCustomProviderModels`,
`config/addCustomProviderModel`, `config/updateCustomProviderModel`,
`config/removeCustomProviderModel`, and `config/testCustomProvider`
messages, and Ollama status probed through `config/testCustomProvider`
against the configured Ollama `/v1` models endpoint. Provider API keys
are refused in the editor: akho-backend has no secret-store endpoint
and rejects plaintext keys, so keys belong in backend environment
secret references. The Ollama address saved in Settings is the
editor-local probe address; backend `OLLAMA_URL` controls chat models.

Not yet backed by akho-backend endpoints, failing with a clear
capability error in the UI and changing nothing: git panel, shell
panel, rename/delete file, image/PDF read (file endpoint is text
only), SSH tunnel status/connect. The editor image ships no default
`AKHO_TOKEN`; without one the proxy injects an empty bearer and the
backend rejects it. Anyone who can reach the editor port can use the
proxied backend, so bind it to loopback or a trusted network only
(compose does this via the gateway).

## Test

```bash
npm run tsc:check
npm test
npm run build
```
