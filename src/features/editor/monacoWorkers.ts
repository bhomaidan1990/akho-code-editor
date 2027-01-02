import type * as Monaco from "monaco-editor/editor";

export function workerFileForLabel(label: string): string {
  switch (label.trim().toLowerCase()) {
    case "json":
    case "jsonc":
      return "json.worker.js";
    case "css":
    case "scss":
    case "less":
      return "css.worker.js";
    case "html":
    case "handlebars":
    case "razor":
      return "html.worker.js";
    case "typescript":
    case "javascript":
    case "typescriptreact":
    case "javascriptreact":
      return "ts.worker.js";
    default:
      return "editor.worker.js";
  }
}

export function siblingAssetUrl(
  file: string,
  scriptSrc: string | undefined,
  pageHref: string,
): string {
  return new URL(`./${file}`, scriptSrc || pageHref).href;
}

export function workbenchAssetUrl(file: string): string {
  const script = document.querySelector<HTMLScriptElement>(
    'script[src*="workbench.js"]',
  );
  return siblingAssetUrl(file, script?.src, location.href);
}

export const boundedDiffOptions = {
  renderSideBySide: true,
  useInlineViewWhenSpaceIsLimited: true,
  renderSideBySideInlineBreakpoint: 900,
  maxComputationTime: 5000,
  maxFileSize: 50,
  diffAlgorithm: "advanced",
} as const;

type MonacoLanguages =
  typeof import("monaco-editor/languages/features/register.all");

export function configureMonaco(
  monaco: typeof Monaco,
  languages: MonacoLanguages,
) {
  const { css, html, json, typescript } = languages;
json.jsonDefaults.setDiagnosticsOptions({ validate: true });
css.cssDefaults.setDiagnosticsOptions({ validate: true });
css.scssDefaults.setDiagnosticsOptions({ validate: true });
css.lessDefaults.setDiagnosticsOptions({ validate: true });
void html;
for (const defaults of [
  typescript.typescriptDefaults,
  typescript.javascriptDefaults,
]) {
  defaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
  });
  defaults.setCompilerOptions({
    ...defaults.getCompilerOptions(),
    allowJs: true,
    checkJs: false,
    strict: false,
    noEmit: true,
    skipLibCheck: true,
  });
  defaults.setModeConfiguration({
    ...defaults.modeConfiguration,
    hovers: false,
    definitions: false,
    references: false,
    rename: false,
    codeActions: false,
    documentRangeFormattingEdits: false,
    diagnostics: true,
  });
}

self.MonacoEnvironment = {
  getWorker: (_moduleId: string, label: string) =>
    new Worker(workbenchAssetUrl(workerFileForLabel(label))),
};

monaco.editor.defineTheme("continue-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#0f1115",
    "editor.lineHighlightBackground": "#151920",
    "editorLineNumber.foreground": "#4a5163",
    "editorLineNumber.activeForeground": "#8b93a7",
    "editorGutter.background": "#0f1115",
    "diffEditor.insertedTextBackground": "#3ecf8e22",
    "diffEditor.removedTextBackground": "#f26d6d22",
    "diffEditor.insertedLineBackground": "#3ecf8e14",
    "diffEditor.removedLineBackground": "#f26d6d14",
    "scrollbarSlider.background": "#262c3880",
  },
});

monaco.editor.defineTheme("continue-light", {
  base: "vs",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#f6f7fb",
    "editor.lineHighlightBackground": "#eef0f6",
    "editorLineNumber.foreground": "#a0a7b8",
    "editorLineNumber.activeForeground": "#4a5163",
    "editorGutter.background": "#f6f7fb",
    "diffEditor.insertedTextBackground": "#1f9d6326",
    "diffEditor.removedTextBackground": "#d6454526",
    "diffEditor.insertedLineBackground": "#1f9d6314",
    "diffEditor.removedLineBackground": "#d6454514",
    "scrollbarSlider.background": "#c3c9d680",
  },
});

}
