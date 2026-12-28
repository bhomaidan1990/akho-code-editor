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

Open http://127.0.0.1:3001 and enter the akho-backend token when asked.
Without a backend proxy, pass `?backend=http://127.0.0.1:8080` once; the
backend URL and token are kept in local storage.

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
chat/plan/review events over the WebSocket envelope, chat bridge via
postMessage for the embedded-chat layout.

Not yet backed by akho-backend endpoints, failing with a clear error in
the UI: git panel, shell panel, rename/delete file, image/PDF read,
provider settings, Ollama status, SSH status. Browser WebSocket cannot
send the Authorization header akho-backend requires, so the socket needs
a gateway that injects auth or a backend query-token option; REST calls
work with the bearer token.

## Test

```bash
npm run tsc:check
npm test
npm run build
```
