import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readdir, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ProgressStore, validId, type Entry } from "../server/store.ts";

const ENTRY: Entry = {
  workspaceId: "w1",
  list: {
    goal: "G",
    items: [{ title: "a", detail: "d", state: "open", you: true }],
    updatedAt: "2026-12-10T10:00:00.000Z",
    seen: { at: "2026-12-10T09:00:00.000Z", items: [{ key: "a", state: "open" }] },
  },
};

async function setup() {
  const parent = await mkdtemp(path.join(tmpdir(), "session-progress-store-"));
  const root = path.join(parent, "data");
  return { parent, root, store: new ProgressStore(root) };
}
const exists = (file: string) => access(file).then(() => true, () => false);

test("validId", () => {
  assert.equal(validId("a1_B-2"), true);
  assert.equal(validId("../x"), false);
  assert.equal(validId(""), false);
  assert.equal(validId("a".repeat(129)), false);
});

test("write then load returns the entry", async () => {
  const { root, store } = await setup();
  await store.write("a1", ENTRY);
  assert.deepEqual(await store.load(), new Map([["a1", ENTRY]]));
  assert.deepEqual(await readdir(root), ["a1.json"]);
});

test("the last of several quick writes wins", async () => {
  const { store } = await setup();
  const later = { ...ENTRY, list: { ...ENTRY.list, goal: "H" } };
  await Promise.all([store.write("a1", ENTRY), store.write("a1", later)]);
  assert.deepEqual(await store.load(), new Map([["a1", later]]));
});

test("archive moves the file aside and restore brings it back", async () => {
  const { root, store } = await setup();
  await store.write("a1", ENTRY);
  await store.archive("a1");
  assert.deepEqual(await readdir(root), ["archived"]);
  assert.deepEqual(await store.load(), new Map());
  assert.deepEqual(await store.restore("a1"), ENTRY);
  assert.deepEqual(await store.load(), new Map([["a1", ENTRY]]));
  assert.deepEqual(await readdir(path.join(root, "archived")), []);
});

test("archive and restore of an agent without a file do nothing", async () => {
  const { root, store } = await setup();
  await store.archive("a1");
  assert.equal(await store.restore("a1"), null);
  assert.deepEqual(await readdir(root), ["archived"]);
});

test("a write queued before an archive lands before it", async () => {
  const { root, store } = await setup();
  await Promise.all([store.write("a1", ENTRY), store.archive("a1")]);
  assert.deepEqual(await readdir(path.join(root, "archived")), ["a1.json"]);
});

test("load deletes files unchanged for 90 days, in both folders", async () => {
  const { root, store } = await setup();
  for (const id of ["old", "young", "oldArchived", "youngArchived"]) await store.write(id, ENTRY);
  await store.archive("oldArchived");
  await store.archive("youngArchived");
  const now = new Date("2026-12-12T12:00:00.000Z");
  const day = 24 * 60 * 60 * 1000;
  const age = async (file: string, days: number) => {
    const at = new Date(now.getTime() - days * day);
    await utimes(file, at, at);
  };
  await age(path.join(root, "old.json"), 91);
  await age(path.join(root, "young.json"), 89);
  await age(path.join(root, "archived", "oldArchived.json"), 91);
  await age(path.join(root, "archived", "youngArchived.json"), 89);
  assert.deepEqual([...(await store.load(now)).keys()], ["young"]);
  assert.deepEqual((await readdir(root)).sort(), ["archived", "young.json"]);
  assert.deepEqual(await readdir(path.join(root, "archived")), ["youngArchived.json"]);
});

test("write rejects an invalid id", async () => {
  const { parent, store } = await setup();
  await assert.rejects(store.write("../x", ENTRY));
  assert.equal(await exists(path.join(parent, "x.json")), false);
});

test("archive and restore of an invalid id touch no file", async () => {
  const { parent, store } = await setup();
  await writeFile(path.join(parent, "x.json"), "{}");
  await store.archive("../x");
  assert.equal(await store.restore("../x"), null);
  assert.equal(await exists(path.join(parent, "x.json")), true);
});

test("load skips a corrupt file", async (t: TestContext) => {
  const error = t.mock.method(console, "error", () => {});
  const { root, store } = await setup();
  await store.write("a1", ENTRY);
  await writeFile(path.join(root, "bad.json"), "{");
  assert.deepEqual(await store.load(), new Map([["a1", ENTRY]]));
  assert.equal(error.mock.callCount(), 1);
});

test("load skips a foreign file", async (t: TestContext) => {
  const error = t.mock.method(console, "error", () => {});
  const { root, store } = await setup();
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "other.json"), '{"x":1}');
  await writeFile(path.join(root, "notes.txt"), "hi");
  assert.deepEqual(await store.load(), new Map());
  assert.equal(error.mock.callCount(), 1);
});

test("load of a missing root is empty", async () => {
  const { store } = await setup();
  assert.deepEqual(await store.load(), new Map());
});

test("load accepts items without a number", async () => {
  const { root, store } = await setup();
  await mkdir(root, { recursive: true });
  // As the version before numbered items wrote it.
  const file =
    '{"workspaceId":"w1","list":{"goal":"G","items":[{"title":"a","state":"done","you":false},' +
    '{"title":"b","detail":"d","state":"open","you":true}],"updatedAt":"2026-12-10T10:00:00.000Z",' +
    '"seen":{"at":"2026-12-10T09:00:00.000Z","items":[{"key":"a","state":"open"}]}}}';
  await writeFile(path.join(root, "a1.json"), file);
  assert.deepEqual(await store.load(), new Map([["a1", JSON.parse(file)]]));
});
