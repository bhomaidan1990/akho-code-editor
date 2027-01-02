import assert from "node:assert/strict";
import test from "node:test";
import { matchPlanPath } from "./explorer.ts";

test("matchPlanPath matches relative and absolute plan paths", () => {
  assert.equal(matchPlanPath(".continue/plans/a/PLAN.md", ".continue/plans/a/PLAN.md"), true);
  assert.equal(matchPlanPath("/ws/.continue/plans/a/PLAN.md", ".continue/plans/a/PLAN.md"), true);
  assert.equal(matchPlanPath(".continue/plans/a/PLAN.md", ".continue/plans/b/PLAN.md"), false);
  assert.equal(matchPlanPath(undefined, "PLAN.md"), false);
  assert.equal(matchPlanPath("/ws/.continue/plans/a/PLAN.md", "PLAN.md"), false);
  assert.equal(matchPlanPath("PLAN.md", "/ws/.continue/plans/a/PLAN.md"), false);
  assert.equal(matchPlanPath("/project/.continue/plans/a/PLAN.md", ".continue/plans/a/PLAN.md"), true);
  assert.equal(matchPlanPath("/project-extra/.continue/plans/a/PLAN.md", "extra/.continue/plans/a/PLAN.md"), false);
});
