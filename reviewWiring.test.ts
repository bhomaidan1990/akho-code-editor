import assert from "node:assert/strict";
import test from "node:test";
import { reviewChangeCounts } from "./reviewWiring.ts";

test("reviewChangeCounts counts added and removed lines", () => {
  assert.deepEqual(
    reviewChangeCounts([
      {
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 4,
        originalStartLineNumber: 2,
        originalEndLineNumber: 2,
      },
      {
        modifiedStartLineNumber: 9,
        modifiedEndLineNumber: 0,
        originalStartLineNumber: 8,
        originalEndLineNumber: 10,
      },
    ]),
    { added: 3, removed: 4 },
  );
});
