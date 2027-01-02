import assert from "node:assert/strict";
import test from "node:test";
import {
  folderBreadcrumbCrumbs,
  restoredChatWidth,
  workspacePaneSizes,
} from "./workspace.ts";

test("folderBreadcrumbCrumbs builds cumulative host paths", () => {
  assert.deepEqual(folderBreadcrumbCrumbs("/home/belal/ws"), [
    { label: "/", path: "/" },
    { label: "home", path: "/home" },
    { label: "belal", path: "/home/belal" },
    { label: "ws", path: "/home/belal/ws" },
  ]);
  assert.deepEqual(folderBreadcrumbCrumbs("/"), [{ label: "/", path: "/" }]);
});

test("narrow workspace keeps a usable editor instead of squeezing it out", () => {
  const [explorer, editor, chat] = workspacePaneSizes(800, true, 0);
  assert.equal(explorer + editor + chat, 800);
  assert.ok(editor >= 320, `editor ${editor}`);
  assert.ok(chat >= 240, `chat ${chat}`);
  const wide = workspacePaneSizes(1600, true, 900);
  assert.equal(wide[0] + wide[1] + wide[2], 1600);
  assert.ok(wide[1] >= 320);
  assert.ok(wide[2] <= 640);
  const hidden = workspacePaneSizes(700, false, 0);
  assert.ok(hidden[1] >= 320, `editor ${hidden[1]}`);
});

test("user chat width restores after a narrow squeeze only when editor fits", () => {
  assert.equal(restoredChatWidth(1600, 300, 248, 520), 520);
  assert.equal(restoredChatWidth(900, 300, 248, 520), undefined);
  assert.equal(restoredChatWidth(1600, 300, 520, 520), undefined);
  assert.equal(restoredChatWidth(1600, 300, 248, undefined), undefined);
});
