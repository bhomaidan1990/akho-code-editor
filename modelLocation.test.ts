import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dedupeLocalTitle,
  formatEndpointDisplay,
  isPlaceholderModelAlias,
  modelDisplayName,
  modelDisplayNames,
  normalizeModelIdentity,
  humanizeModelSlug,
  scrubPlaceholderAliases,
  sidebarModelLocation,
} from "./modelLocation.ts";

const labels = { ollama: "Ollama", groq: "Groq", openai: "OpenAI" };
const ollamaUrl = "http://localhost:11434";

test("sidebar model location: local, ssh, remote and cloud are distinct", () => {
  assert.deepEqual(
    sidebarModelLocation("ollama", undefined, ollamaUrl, labels),
    { kind: "local", where: "Local · port 11434", badge: "Local" },
  );
  assert.equal(
    sidebarModelLocation(
      "ollama",
      "http://host.docker.internal:11434",
      ollamaUrl,
      labels,
    ).kind,
    "local",
  );
  assert.equal(
    sidebarModelLocation(
      "ollama",
      "http://localhost:11435",
      ollamaUrl,
      labels,
      [{ title: "ai-pc", apiBase: "http://localhost:11435", ssh: {} }],
    ).kind,
    "ssh",
  );
  // Explicit overlay origin wins over the loopback endpoint, with no
  // provider list needed; local loopback stays green.
  assert.deepEqual(
    sidebarModelLocation(
      "ollama",
      "http://127.0.0.1:38949",
      ollamaUrl,
      labels,
      [],
      "ssh",
      "GPU",
    ),
    { kind: "ssh", where: "GPU · :38949", badge: "" },
  );
  // LAN / tailnet endpoints are remote, not cloud (regression: every
  // non-Ollama remote endpoint used to be labelled Cloud).
  for (const apiBase of [
    "http://ai-pc:11434/v1",
    "http://ai-pc.tail1234.ts.net:11434/v1",
    "http://192.168.1.50:11434/v1",
    "http://100.101.102.103:8080/v1",
  ]) {
    assert.equal(
      sidebarModelLocation("openai", apiBase, ollamaUrl, labels).kind,
      "remote",
      apiBase,
    );
  }
  // Self-hosted Ollama at a public address is remote; a cloud provider
  // at its public API is cloud.
  assert.equal(
    sidebarModelLocation(
      "ollama",
      "https://models.example.com:11434",
      ollamaUrl,
      labels,
    ).kind,
    "remote",
  );
  assert.deepEqual(sidebarModelLocation("groq", undefined, ollamaUrl, labels), {
    kind: "cloud",
    where: "Cloud · Groq",
    badge: "Cloud",
  });
  assert.equal(
    sidebarModelLocation(
      "ollama",
      undefined,
      ollamaUrl,
      labels,
      [],
      "ssh",
      "ai-pc",
    ).kind,
    "ssh",
  );
  assert.equal(
    sidebarModelLocation(
      "ollama",
      undefined,
      ollamaUrl,
      labels,
      [],
      "ssh",
      "ai-pc",
    ).kind,
    "ssh",
  );
  assert.equal(
    sidebarModelLocation(
      "openai",
      "https://api.openai.com/v1",
      ollamaUrl,
      labels,
    ).kind,
    "cloud",
  );
});

test("endpoint display is host and path without trailing slash", () => {
  assert.equal(
    formatEndpointDisplay("http://host.docker.internal:8888/v1/"),
    "host.docker.internal:8888/v1",
  );
  assert.equal(
    formatEndpointDisplay("https://models.example.com:11434///"),
    "models.example.com:11434",
  );
  assert.equal(formatEndpointDisplay("not a url///"), "not a url");
  assert.equal(formatEndpointDisplay(undefined), "");
});

test("Local title dedupes against the This PC group", () => {
  assert.equal(
    dedupeLocalTitle("Local", "LlamaRack / llama.cpp"),
    "LlamaRack / llama.cpp",
  );
  assert.equal(
    dedupeLocalTitle(" local ", "Ollama (legacy)"),
    "Ollama (legacy)",
  );
  assert.equal(dedupeLocalTitle("GPU box", "LlamaRack / llama.cpp"), "GPU box");
  assert.deepEqual(
    sidebarModelLocation("llamarack", undefined, "", { llamarack: "Local" }),
    { kind: "local", where: "Local", badge: "Local" },
  );
});

test("placeholder fleet aliases never display, live metadata identity does", () => {
  assert.equal(isPlaceholderModelAlias("fleet-a"), true);
  assert.equal(isPlaceholderModelAlias("fleet_b"), true);
  assert.equal(isPlaceholderModelAlias("fleetwood-model"), false);
  assert.equal(
    modelDisplayName({
      id: "fleet-a",
      displayName: "Coder 30B",
      device: "gpu-box",
      contextLength: 32768,
      slot: 1,
    }),
    "Coder 30B",
  );
  assert.equal(
    modelDisplayName({
      id: "fleet-b",
      title: "fleet-b (gpu-box)",
      providerLabel: "LlamaRack / llama.cpp",
      contextLength: 65536,
      slot: 2,
    }),
    "gpu-box · LlamaRack / llama.cpp · 64K ctx · slot 2",
  );
  assert.equal(modelDisplayName({ id: "fleet-a" }), "Model server model");
  assert.equal(
    modelDisplayName({ id: "real-model", title: "Real (fleet-a)" }),
    "Real",
  );
});

test("duplicate model instances distinguish by device context slot", () => {
  assert.deepEqual(
    modelDisplayNames([
      { id: "fleet-a", displayName: "Coder", device: "box-one", contextLength: 32768, slot: 1 },
      { id: "fleet-b", displayName: "Coder", device: "box-two", contextLength: 32768, slot: 1 },
      { id: "fleet-c", displayName: "Coder", device: "box-one", contextLength: 65536, slot: 2 },
    ]),
    ["Coder · box-one · 32K ctx", "Coder · box-two · 32K ctx", "Coder · box-one · 64K ctx"],
  );
  assert.deepEqual(
    modelDisplayNames([
      { id: "fleet-a", device: "gpu-box" },
      { id: "fleet-b", device: "gpu-box" },
    ]),
    ["gpu-box · instance 1", "gpu-box · instance 2"],
  );
});

test("normalize live model metadata objects and legacy strings", () => {
  assert.deepEqual(normalizeModelIdentity("fleet-a", { device: "gpu-box" }), {
    id: "fleet-a",
    device: "gpu-box",
  });
  assert.deepEqual(
    normalizeModelIdentity({
      model: "fleet-b",
      displayName: "Coder",
      deviceName: "gpu-box",
      context: 32768,
      slotId: 2,
    }),
    {
      id: "fleet-b",
      displayName: "Coder",
      device: "gpu-box",
      contextLength: 32768,
      slot: 2,
    },
  );
});

test("backend detail text is scrubbed of placeholder aliases", () => {
  assert.equal(
    scrubPlaceholderAliases("fleet-a (gpu-box) failed, fleet-b offline"),
    "gpu-box failed, model server model offline",
  );
});

test("encoded live slug displays meaningful model context replica, slug hidden", () => {
  const slug = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r1";
  assert.equal(
    humanizeModelSlug(slug),
    "LFM2.5 1.2B Instruct Q4_K_M",
  );
  assert.equal(humanizeModelSlug("real-model"), undefined);
  assert.equal(
    modelDisplayName({ id: slug, device: "gpu-box" }),
    "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 1",
  );
  assert.deepEqual(
    modelDisplayNames([
      { id: slug, device: "gpu-box" },
      {
        id: "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r2",
        device: "gpu-box",
      },
    ]),
    [
      "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 1",
      "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 2",
    ],
  );
  assert.deepEqual(normalizeModelIdentity(slug, { device: "gpu-box" }), {
    id: slug,
    device: "gpu-box",
    displayName: "LFM2.5 1.2B Instruct Q4_K_M",
    contextLength: 32768,
    parallel: 1,
    accelerator: "CUDA 0",
    replica: 1,
  });
  assert.equal(
    modelDisplayName({
      id: "stable-id",
      displayName: "Coder",
      device: "gpu-box",
      contextLength: 32768,
      replica: 2,
    }),
    "Coder · 32K ctx · replica 2",
  );
});

test("local accelerator slug and Local-OpenAI title display meaningful identity", () => {
  assert.equal(humanizeModelSlug("lfm2-5-gtx"), "LFM2.5");
  assert.equal(modelDisplayName({ id: "lfm2-5-gtx", device: "This PC" }), "LFM2.5 · GTX");
  assert.equal(
    dedupeLocalTitle("Local-OpenAI", "LlamaRack / llama.cpp"),
    "LlamaRack / llama.cpp",
  );
  assert.equal(
    dedupeLocalTitle("local openai", "LlamaRack / llama.cpp"),
    "LlamaRack / llama.cpp",
  );
});
