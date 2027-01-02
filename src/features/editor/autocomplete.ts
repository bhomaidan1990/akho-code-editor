import type * as Monaco from "monaco-editor/editor";
import type { HostApi } from "../../integration/hostApi.ts";
import type { createEditorTabs } from "./editorTabs.ts";

export function completionEndColumn(
  completion: string,
  line: string,
  column: number,
) {
  const rest = line.slice(column - 1);
  const replacesRest = completion.includes("\n") || completion.endsWith(rest);
  return replacesRest ? line.length + 1 : column;
}

export interface InlineCompletionDeps {
  monaco: typeof Monaco;
  desktop: HostApi;
  editorTabs: ReturnType<typeof createEditorTabs>;
  getActiveProjectId: () => string | null;
}

export function registerInlineCompletions(deps: InlineCompletionDeps) {
  const { monaco, desktop, editorTabs } = deps;
monaco.languages.registerInlineCompletionsProvider(
  { scheme: "file" },
  {
    async provideInlineCompletions(model, position, context, token) {
      if (!deps.getActiveProjectId() || model !== editorTabs.getActiveTab()?.model) return { items: [] };
      const suggestion = context.selectedSuggestionInfo;
      const [completion] = await desktop.complete(deps.getActiveProjectId()!, {
        isUntitledFile: false,
        completionId: crypto.randomUUID(),
        filepath: model.uri.toString(),
        pos: { line: position.lineNumber - 1, character: position.column - 1 },
        recentlyVisitedRanges: [],
        recentlyEditedRanges: [],
        manuallyPassFileContents: model.getValue(
          monaco.editor.EndOfLinePreference.LF,
        ),
        selectedCompletionInfo: suggestion && {
          text: suggestion.text,
          range: {
            start: {
              line: suggestion.range.startLineNumber - 1,
              character: suggestion.range.startColumn - 1,
            },
            end: {
              line: suggestion.range.endLineNumber - 1,
              character: suggestion.range.endColumn - 1,
            },
          },
        },
      });
      if (!completion || token.isCancellationRequested) return { items: [] };
      const { text: insertText, replaces } = completion;
      if (replaces) {
        const endLine = replaces.startLine + replaces.text.split("\n").length;
        const range = model.validateRange(
          new monaco.Range(
            replaces.startLine + 1,
            1,
            endLine,
            Number.MAX_SAFE_INTEGER,
          ),
        );
        const current = model.getValueInRange(
          range,
          monaco.editor.EndOfLinePreference.LF,
        );
        if (current !== replaces.text || insertText === current) {
          return { items: [] };
        }
        return { items: [{ insertText, range, isInlineEdit: true }] };
      }
      if (!insertText) return { items: [] };
      return {
        items: [
          {
            insertText,
            range: new monaco.Range(
              position.lineNumber,
              position.column,
              position.lineNumber,
              completionEndColumn(
                insertText,
                model.getLineContent(position.lineNumber),
                position.column,
              ),
            ),
          },
        ],
      };
    },
    disposeInlineCompletions() {},
  },
);
}
