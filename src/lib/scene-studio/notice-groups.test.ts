import assert from "node:assert/strict";
import test from "node:test";
import { collapseLeftOut, groupNotices, headingForProblem, noticesFromFlash, summariseNotices, type Notice } from "./notice-groups.ts";

test("a multi-line message becomes one notice per line with a heading", () => {
  const notices = noticesFromFlash("problem", [
    '"build/lib.py" in "x.zip" was left out because Scene Studio does not use .py files.',
    '"build/part1.png.bak" in "x.zip" was left out because Scene Studio does not use .bak files.',
    '"big.json" in "x.zip" was skipped: it is larger than 8 MB.',
    "The saved project could not be opened.",
    "",
  ].join("\n"));
  assert.equal(notices.length, 4);
  assert.deepEqual(notices.map((notice) => notice.heading), ["Files left out", "Files left out", "Files skipped", "Needs attention"]);
  assert.ok(notices.every((notice) => notice.kind === "problem" && notice.dismissible));
});

test("windows line endings and blank lines do not make empty notices", () => {
  const notices = noticesFromFlash("ok", "3 files added to the scene input.\r\n\r\n  \r\n");
  assert.deepEqual(notices.map((notice) => notice.text), ["3 files added to the scene input."]);
  assert.equal(notices[0]?.kind, "ok");
  assert.equal(notices[0]?.heading, "Done");
});

test("headings tell a dropped file from a real failure", () => {
  assert.equal(headingForProblem('"a.py" in "z.zip" was left out because Scene Studio does not use .py files.'), "Files left out");
  assert.equal(headingForProblem('"a.png" in "z.zip" was skipped: damaged.'), "Files skipped");
  assert.equal(headingForProblem("Add some photos or video clips first; the story is built from them."), "Needs attention");
});

test("groups put problems first, then notes, then done, and keep first-seen order inside a kind", () => {
  const input: Notice[] = [
    { kind: "ok", heading: "Done", text: "2 files added." },
    { kind: "note", heading: "About your files", text: "photo.png was uploaded but the scene does not use it." },
    { kind: "problem", heading: "Files left out", text: "a.py left out." },
    { kind: "problem", heading: "Needs attention", text: "Something failed." },
    { kind: "problem", heading: "Files left out", text: "b.py left out." },
  ];
  const groups = groupNotices(input);
  assert.deepEqual(groups.map((group) => group.heading), ["Files left out", "Needs attention", "About your files", "Done"]);
  assert.deepEqual(groups[0]?.items, ["a.py left out.", "b.py left out."]);
});

test("a repeated message is listed once", () => {
  const groups = groupNotices([
    { kind: "note", heading: "About your files", text: "same" },
    { kind: "note", heading: "About your files", text: "same" },
    { kind: "note", heading: "About your files", text: "  same  " },
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0]?.items, ["same"]);
});

test("a group can be cleared only when every message in it can be", () => {
  const groups = groupNotices([
    { kind: "problem", heading: "Scene JSON", text: "The scene JSON has 2 errors.", dismissible: false },
    { kind: "problem", heading: "Scene JSON", text: "Another.", dismissible: true },
    { kind: "problem", heading: "Needs attention", text: "One-off.", dismissible: true },
  ]);
  assert.equal(groups.find((group) => group.heading === "Scene JSON")?.dismissible, false);
  assert.equal(groups.find((group) => group.heading === "Needs attention")?.dismissible, true);
});

test("the summary shows the top heading, its first message and the total", () => {
  const groups = groupNotices([
    ...noticesFromFlash("problem", '"a.py" in "z.zip" was left out because Scene Studio does not use .py files.\n"b.py" in "z.zip" was left out because Scene Studio does not use .py files.'),
    { kind: "note", heading: "About your files", text: "A note." },
  ]);
  const summary = summariseNotices(groups);
  assert.ok(summary);
  assert.equal(summary.heading, "Files left out");
  assert.equal(summary.kind, "problem");
  assert.match(summary.preview, /^"a\.py"/);
  assert.equal(summary.total, 3);
  assert.equal(summary.groups, 2);
});

test("no notices means no summary", () => {
  assert.equal(summariseNotices(groupNotices([])), null);
  assert.equal(summariseNotices(groupNotices([{ kind: "ok", heading: "Done", text: "   " }])), null);
});

const leftOut = (name: string, zip = "x.zip", ext = ".py") => '"' + name + '" in "' + zip + '" was left out because Scene Studio does not use ' + ext + " files.";

test("three or more files of one kind from one zip become one line", () => {
  const names = ["build/lib.py", "build/a.py", "build/b.py", "build/c.py", "build/d.py", "build/e.py"];
  const out = collapseLeftOut([...names.map((name) => leftOut(name)), "Something else."]);
  assert.equal(out.length, 2);
  assert.equal(out[0], '6 .py files in "x.zip" were left out because Scene Studio does not use .py files ("build/lib.py", "build/a.py", "build/b.py", "build/c.py" and 2 more).');
  assert.equal(out[1], "Something else.");
});

test("two files, or files from different zips or of different kinds, stay as they are", () => {
  const two = [leftOut("a.py"), leftOut("b.py")];
  assert.deepEqual(collapseLeftOut(two), two);
  const mixed = [leftOut("a.py", "x.zip"), leftOut("b.py", "y.zip"), leftOut("c.py", "x.zip"), leftOut("d.sh", "x.zip", ".sh")];
  assert.deepEqual(collapseLeftOut(mixed), mixed);
});

test("the one-line version keeps its place and still counts as files left out", () => {
  const lines = ["First problem.", leftOut("a.py"), "Middle problem.", leftOut("b.py"), leftOut("c.py")];
  const out = collapseLeftOut(lines);
  assert.equal(out.length, 3);
  assert.equal(out[0], "First problem.");
  assert.match(out[1] ?? "", /^3 \.py files in "x\.zip" were left out/);
  assert.equal(out[2], "Middle problem.");
  const notices = noticesFromFlash("problem", lines.join("\n"));
  assert.equal(headingForProblem(notices[1]?.text ?? ""), "Files left out");
  assert.equal(notices[1]?.heading, "Files left out");
});

test("a file with no extension is described without a dot", () => {
  const noExt = (name: string) => '"' + name + '" in "x.zip" was left out because Scene Studio does not use this kind of files.';
  const out = collapseLeftOut([noExt("Makefile"), noExt("LICENSE"), noExt("README")]);
  assert.equal(out.length, 1);
  assert.equal(out[0], '3 files in "x.zip" were left out because Scene Studio does not use this kind of file ("Makefile", "LICENSE", "README").');
});
