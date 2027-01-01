// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { fileName, folders, foldersOf } from "../src/lib/paths.ts";

const USERS = "Users";
const MAC = `/${USERS}/sam`;

test("a path reads the same on every system", () => {
  for (const home of [MAC, "/home/sam", `C:${MAC}`, "c:\\Users\\Sam Lee"]) {
    const slash = home.includes("\\") ? "\\" : "/";
    const file = [home, "Pictures", "GrabThat", "Mail 1.png"].join(slash);
    assert.equal(fileName(file), "Mail 1.png");
    assert.equal(foldersOf(file), "Pictures › GrabThat", file);
    assert.equal(folders([home, "Pictures", ""].join(slash)), "Pictures");
    assert.equal(folders(home), "", "home");
    assert.equal(folders(home + slash), "");
  }
  assert.equal(folders("D:\\Shots\\New"), "D: › Shots › New");
  assert.equal(foldersOf("\\\\office\\share\\a.png"), "office › share");
  assert.equal(folders("/Volumes/Backup/Shots"), "Volumes › Backup › Shots");
});

test("a backslash in a name isn't a folder, but on Windows", () => {
  assert.equal(fileName(`${MAC}/Desktop/a\\b.png`), "a\\b.png");
  assert.equal(fileName("a\\b.grabthat"), "a\\b.grabthat");
  assert.equal(fileName(""), "");
});
