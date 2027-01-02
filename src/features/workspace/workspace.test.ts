import assert from "node:assert/strict";
import test from "node:test";
import { folderBreadcrumbCrumbs } from "./workspace.ts";

test("folderBreadcrumbCrumbs builds cumulative host paths", () => {
  assert.deepEqual(folderBreadcrumbCrumbs("/home/belal/ws"), [
    { label: "/", path: "/" },
    { label: "home", path: "/home" },
    { label: "belal", path: "/home/belal" },
    { label: "ws", path: "/home/belal/ws" },
  ]);
  assert.deepEqual(folderBreadcrumbCrumbs("/"), [{ label: "/", path: "/" }]);
});
