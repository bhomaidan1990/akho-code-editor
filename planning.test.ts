import assert from "node:assert/strict";
import test from "node:test";
import { managedPlanCandidates } from "./planning.ts";

test("managedPlanCandidates keeps only plan directories", () => {
  assert.deepEqual(
    managedPlanCandidates([
      { name: "alpha", isDir: true },
      { name: "notes.txt", isDir: false },
      { name: "a/b", isDir: true },
    ]),
    [".continue/plans/alpha/PLAN.md"],
  );
});
