import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { prepareProfileDirectory } from "../electron/profile";
import { skipUnlessClaudeEdition } from './helpers/edition-skips';

test("profile rename prefers the previous profile, copies only settings and retains sources", { skip: skipUnlessClaudeEdition() }, async () => {
  const appData = await mkdtemp(path.join(os.tmpdir(), "soft-profile-"));
  try {
    const legacy = path.join(appData, "delicate-hearts");
    const older = path.join(appData, "mmd-desk-mate");
    await mkdir(path.join(legacy, "chat"), { recursive: true });
    await mkdir(older);
    const settings = JSON.stringify({
      model: { path: "C:/private-model/model.pmx" },
      camera: { yaw: 35, pitch: 8 },
    });
    await writeFile(path.join(legacy, "settings.json"), settings);
    await writeFile(path.join(older, "settings.json"), "older settings");
    await writeFile(path.join(legacy, "chat", "private.json"), "private chat");
    await writeFile(path.join(legacy, "auth.json"), "private credential");
    const directory = prepareProfileDirectory(appData);
    // Without an explicit profile (a source run): the development folder; only the stable channel uses soft-hearts-claude.
    assert.equal(directory, path.join(appData, "soft-hearts-claude-dev"));
    await assert.rejects(readdir(path.join(appData, "soft-hearts-claude")));
    assert.equal(
      await readFile(path.join(directory, "settings.json"), "utf8"),
      settings,
    );
    assert.deepEqual(await readdir(directory), ["settings.json"]);
    assert.equal(
      await readFile(path.join(legacy, "settings.json"), "utf8"),
      settings,
    );
    assert.equal(
      await readFile(path.join(legacy, "chat", "private.json"), "utf8"),
      "private chat",
    );
    assert.equal(
      await readFile(path.join(older, "settings.json"), "utf8"),
      "older settings",
    );
  } finally {
    await rm(appData, { recursive: true, force: true });
  }
});

test("two starts at the same moment, or one that ends in the middle of the copy: settings.json is there whole or not at all, and one that exists is kept", async () => {
  const appData = await mkdtemp(path.join(os.tmpdir(), "soft-hearts-profile-"));
  const real = { ...fs };
  const patch = (name: "copyFileSync" | "linkSync", value: unknown) => { (fs as unknown as Record<string, unknown>)[name] = value; syncBuiltinESMExports(); };
  try {
    await mkdir(path.join(appData, "delicate-hearts"));
    await writeFile(path.join(appData, "delicate-hearts", "settings.json"), '{"whole":true}');
    const directory = path.join(appData, "soft-hearts-claude-dev"), target = path.join(directory, "settings.json");
    // The process dies halfway through the copy.
    patch("copyFileSync", (_from: string, to: string) => { real.writeFileSync(to, '{"who'); throw Object.assign(new Error("cut off"), { code: "EIO" }); });
    assert.throws(() => prepareProfileDirectory(appData), /cut off/);
    assert.ok(!fs.existsSync(target), "no half file: the next start copies again");
    // The other instance gets there first, between this one's copy and its place.
    patch("copyFileSync", (from: string, to: string) => { real.copyFileSync(from, to); if (!real.existsSync(target)) real.writeFileSync(target, "the other one's"); });
    prepareProfileDirectory(appData);
    assert.equal(await readFile(target, "utf8"), "the other one's");
    await rm(target);
    // A disk without links.
    patch("copyFileSync", real.copyFileSync); patch("linkSync", () => { throw Object.assign(new Error("no links"), { code: "EPERM" }); });
    prepareProfileDirectory(appData);
    assert.equal(await readFile(target, "utf8"), '{"whole":true}');
    assert.deepEqual(await readdir(directory), ["settings.json"]);
  } finally { patch("copyFileSync", real.copyFileSync); patch("linkSync", real.linkSync); await rm(appData, { recursive: true, force: true }); }
});

test("profile rename falls back to the older profile only when previous settings are absent", async () => {
  const appData = await mkdtemp(path.join(os.tmpdir(), "soft-fallback-"));
  try {
    await mkdir(path.join(appData, "delicate-hearts"));
    const older = path.join(appData, "mmd-desk-mate");
    await mkdir(older);
    await writeFile(path.join(older, "settings.json"), "older settings");
    const directory = prepareProfileDirectory(appData);
    assert.equal(
      await readFile(path.join(directory, "settings.json"), "utf8"),
      "older settings",
    );
    assert.deepEqual(await readdir(directory), ["settings.json"]);
    assert.equal(
      await readFile(path.join(older, "settings.json"), "utf8"),
      "older settings",
    );
  } finally {
    await rm(appData, { recursive: true, force: true });
  }
});

test("profile rename never overwrites an existing canonical settings file", async () => {
  const appData = await mkdtemp(path.join(os.tmpdir(), "soft-existing-"));
  try {
    await mkdir(path.join(appData, "mmd-desk-mate"));
    await mkdir(path.join(appData, "delicate-hearts"));
    await mkdir(path.join(appData, "soft-hearts-claude-dev"));
    await writeFile(
      path.join(appData, "mmd-desk-mate", "settings.json"),
      "legacy",
    );
    await writeFile(
      path.join(appData, "delicate-hearts", "settings.json"),
      "previous profile",
    );
    const current = path.join(appData, "soft-hearts-claude-dev", "settings.json");
    await writeFile(current, "current user choices");
    prepareProfileDirectory(appData);
    assert.equal(await readFile(current, "utf8"), "current user choices");
  } finally {
    await rm(appData, { recursive: true, force: true });
  }
});

test("a private profile override never imports personal settings", async () => {
  const appData = await mkdtemp(path.join(os.tmpdir(), "soft-private-"));
  try {
    await mkdir(path.join(appData, "mmd-desk-mate"));
    await mkdir(path.join(appData, "delicate-hearts"));
    await writeFile(
      path.join(appData, "mmd-desk-mate", "settings.json"),
      "personal settings",
    );
    await writeFile(
      path.join(appData, "delicate-hearts", "settings.json"),
      "previous personal settings",
    );
    const override = path.join(appData, "test-profile");
    assert.equal(prepareProfileDirectory(appData, override), override);
    assert.deepEqual(await readdir(override), []);
    await assert.rejects(readdir(path.join(appData, "soft-hearts-claude")));
    await assert.rejects(readdir(path.join(appData, "soft-hearts-claude-dev")));
  } finally {
    await rm(appData, { recursive: true, force: true });
  }
});
