import assert from "node:assert/strict";
import test from "node:test";
import { arrangePackage } from "./media-package.ts";
import { parseMediaScript } from "./media-script.ts";
import { captionFromName, parseSubtitles, parseTable, sectionTitle } from "./media-text.ts";
import { analyseScene } from "./studio-session.ts";
import type { PackageFile } from "./media-package.ts";

const png = (name: string, w = 1080, h = 2340): PackageFile => ({ name, info: { kind: "image", bytes: 1000, width: w, height: h } });
const twenty = Array.from({ length: 20 }, (_, i) => png(`Screenshot_${i + 1}.png`));
const analyse = (text: string, files: PackageFile[]) => analyseScene(text, { uploads: new Set(files.map((f) => f.name)) });

test("20 screenshots with no description become a vertical story in natural order, and the scene is valid", () => {
  const shuffled = [...twenty].reverse();
  const a = arrangePackage({ files: shuffled });
  assert.equal(a.problems.length, 0, a.problems.join("|"));
  assert.equal(a.counts.image, 20);
  const beats = (a.scene.sequence as { beats: { media: string }[] }).beats;
  assert.deepEqual(beats.map((b) => b.media), Array.from({ length: 20 }, (_, i) => `p${i + 1}`));
  const media = a.scene.media as { id: string; file: string }[];
  assert.equal(media[9].file, "Screenshot_10.png");
  assert.equal(media[1].file, "Screenshot_2.png", "2 before 10");
  assert.deepEqual((a.scene.settings as { width: number; height: number }).width, 720);
  assert.equal((a.scene.settings as { height: number }).height, 1280);
  assert.ok(a.seconds > 20 * 2 && a.seconds < 20 * 4.5, String(a.seconds));
  const s = analyse(a.sceneText, twenty);
  assert.equal(s.ok, true, s.issues.map((i) => i.message).join("|"));
  assert.equal(s.issues.filter((i) => i.code === "unused-upload").length, 0);
});

test("a description of the story is followed photo by photo, in its own words", () => {
  const prompt = [
    "Title: Secondary school, 2012 to 2018",
    'Photo 1: "First day in JSS1", 4 seconds, zoom in',
    "Photo 2 - caption: My best friend Tunde; slide from the left",
    "Photos 3 to 5, 2 seconds each",
    "Photo 6: Graduation day, say: We made it.",
    "Music 1 quiet",
    "Captions at the top",
    "Make it feel nostalgic and warm",
    "Only these",
  ].join("\n");
  const files = [...twenty.slice(0, 8), { name: "song.mp3", info: { kind: "music" as const, bytes: 5, duration: 120 } }];
  const a = arrangePackage({ files, prompt });
  const seq = a.scene.sequence as { beats: Record<string, unknown>[]; music: string; musicVolume: number; captions: { position: string } };
  assert.equal(seq.beats[0].title, "Secondary school, 2012 to 2018");
  assert.deepEqual([seq.beats[1].media, seq.beats[1].caption, seq.beats[1].duration, seq.beats[1].motion], ["photo 1", "First day in JSS1", 4, "zoomIn"]);
  assert.deepEqual([seq.beats[2].caption, seq.beats[2].transition], ["My best friend Tunde", "slideRight"]);
  assert.deepEqual(seq.beats.slice(3, 6).map((b) => [b.media, b.duration]), [["photo 3", 2], ["photo 4", 2], ["photo 5", 2]]);
  assert.deepEqual([seq.beats[6].caption, seq.beats[6].say], ["Graduation day", "We made it."]);
  assert.equal(seq.beats.length, 7, "only the described pictures: 7, 8 are left out");
  assert.equal(seq.music, "music 1");
  assert.equal(seq.musicVolume, 0.2);
  assert.equal(seq.captions.position, "top");
  assert.ok(a.notes.some((n) => /not used as instructions.*nostalgic/.test(n)), a.notes.join("|"));
  const s = analyse(a.sceneText, files);
  assert.equal(s.ok, true, s.issues.map((i) => i.message).join("|"));
});

test("files not described follow at the end, with a note, unless the person says only these", () => {
  const a = arrangePackage({ files: twenty.slice(0, 5), prompt: "Photo 1: Hello\nPhoto 2: Bye" });
  const beats = (a.scene.sequence as { beats: unknown[] }).beats;
  assert.equal(beats.length, 5);
  assert.ok(a.notes.some((n) => /3 files were not described/.test(n)));
});

test("a photo that does not exist is reported with a suggestion, and the beat is kept", () => {
  const a = arrangePackage({ files: [png("first-day.png"), png("graduation.png")], prompt: "Photo 1: ok\nPhoto 7: hmm" });
  assert.ok(a.problems.some((p) => /photo 7/.test(p)), a.problems.join("|"));
});

test("folders become chapters, and sidecar notes become captions", () => {
  const files: PackageFile[] = [
    png("01 Primary school/first-day.jpg", 1600, 900),
    { name: "01 Primary school/first-day.txt", text: "Mum took me\nin a blue uniform" },
    png("01 Primary school/IMG_0002.jpg", 1600, 900),
    png("02_High school/IMG_0001.jpg", 1600, 900),
  ];
  const a = arrangePackage({ files });
  const beats = (a.scene.sequence as { beats: { title?: string; caption?: string; media?: string }[] }).beats;
  assert.deepEqual(beats.map((b) => b.title ?? b.media), ["Primary school", "p1", "p2", "High school", "p3"]);
  assert.equal(beats[1].caption, "Mum took me in a blue uniform");
  assert.equal(beats[2].caption, undefined, "IMG_0002 is not a caption");
  assert.equal((a.scene.settings as { width: number }).width, 1280, "landscape photos make a landscape video");
});

test("a file's name is never written on the picture unless the words ask for it", () => {
  const files = [{ name: "my_dance.mp4", info: { kind: "video" as const, bytes: 10, width: 640, height: 360, duration: 4 } }, png("first-day-at-school.jpg")];
  const captions = (prompt?: string) => (arrangePackage({ files, ...(prompt === undefined ? {} : { prompt }) }).scene.sequence as { beats: { caption?: string }[] }).beats.map((b) => b.caption);
  for (const prompt of [undefined, "", "swap to anime", "make it a cartoon", "don't use the file names as captions", "no file name captions please"]) assert.deepEqual(captions(prompt), [undefined, undefined], String(prompt));
  assert.deepEqual(captions("use the file names as captions"), ["First day at school", "My dance"]);
  assert.ok(!arrangePackage({ files, prompt: "use the file names as captions" }).notes.some((n) => n.includes("not used as instructions")));
});

test("a captions table, a captions list and a subtitle file each caption the pictures", () => {
  const files = [png("a.jpg"), png("b.jpg"), png("c.jpg")];
  const t = arrangePackage({ files: [...files, { name: "captions.csv", text: 'photo,caption,seconds,motion\nc.jpg,"Last, but not least",5,panLeft\na.jpg,First,2,\n' }] });
  const tb = (t.scene.sequence as { beats: Record<string, unknown>[] }).beats;
  assert.deepEqual(tb.map((b) => [b.media, b.caption, b.duration, b.motion]), [["p3", "Last, but not least", 5, "panLeft"], ["p1", "First", 2, undefined], ["p2", undefined, undefined, undefined]]);
  const l = arrangePackage({ files: [...files, { name: "captions.txt", text: "1. One\n2) Two\n- Three" }] });
  assert.deepEqual((l.scene.sequence as { beats: { caption: string }[] }).beats.map((b) => b.caption), ["One", "Two", "Three"]);
  const srt = "1\n00:00:00,000 --> 00:00:02,500\nHello\n\n2\n00:00:02,500 --> 00:00:06,000\nWorld\n\n3\n00:00:06,000 --> 00:00:07,000\n<i>Bye</i>\n";
  const r = arrangePackage({ files: [...files, { name: "story.srt", text: srt }] });
  assert.deepEqual((r.scene.sequence as { beats: { caption: string; duration: number }[] }).beats.map((b) => [b.caption, b.duration]), [["Hello", 2.5], ["World", 3.5], ["Bye", 1]]);
});

test("one voice-over is spread under the pictures; one recording each is matched in order", () => {
  const files = [png("a.jpg"), png("b.jpg"), png("c.jpg"), png("d.jpg")];
  const one = arrangePackage({ files: [...files, { name: "voice.m4a", info: { kind: "voice", bytes: 9, duration: 40 } }] });
  const seq = one.scene.sequence as { photoSeconds: number; beats: { sound?: string }[] };
  assert.equal(seq.photoSeconds, 10);
  assert.equal(seq.beats[0].sound, "r1");
  const each = arrangePackage({ files: [...files.slice(0, 2), { name: "r1.m4a", info: { kind: "voice", bytes: 9, duration: 3 } }, { name: "r2.m4a", info: { kind: "voice", bytes: 9, duration: 5 } }] });
  assert.deepEqual((each.scene.sequence as { beats: { sound?: string }[] }).beats.map((b) => b.sound), ["r1", "r2"]);
});

test("too many pictures shorten each one to fit the limit; an impossible story is reported", () => {
  const many = Array.from({ length: 150 }, (_, i) => png(`p${i + 1}.png`));
  const a = arrangePackage({ files: many });
  assert.ok(a.seconds <= 300, String(a.seconds));
  assert.ok(a.notes.some((n) => /shortened/.test(n)));
  const tooMany = arrangePackage({ files: Array.from({ length: 1500 }, (_, i) => png(`q${i + 1}.png`)) });
  assert.ok(tooMany.problems.some((p) => /seconds/.test(p)));
});

test("the description reader is forgiving", () => {
  const r = parseMediaScript("photo three: 'Me and Ada', for 5 seconds, ken burns\nVideo 1 from 0:03 to 0:09, mute\nSlide 4, fit, focus on the left, dip\nvertical video\nno music\nEach photo 2.5 seconds");
  assert.deepEqual(r.beats[0], { media: "photo 3", caption: "Me and Ada", duration: 5, motion: "auto" });
  assert.deepEqual(r.beats[1], { media: "video 1", in: 3, out: 9, volume: 0 });
  assert.deepEqual(r.beats[2], { media: "photo 4", fit: "contain", focus: [0.25, 0.42], transition: "dip" });
  assert.deepEqual(r.frame, { width: 720, height: 1280 });
  assert.equal(r.noMusic, true);
  assert.equal(r.sequence.photoSeconds, 2.5);
  assert.deepEqual(r.ignored, []);
});

test("text readers: subtitles, tables, names", () => {
  assert.equal(parseSubtitles("WEBVTT\n\n00:01.000 --> 00:03.500\nHi <b>there</b>\n").length, 1);
  assert.deepEqual(parseTable("File;Words\nx.jpg;Hello").rows, [{ file: "x.jpg", caption: "Hello" }]);
  assert.equal(captionFromName("trip/01-first-day-at-school.jpg"), "First day at school");
  assert.equal(captionFromName("IMG_20201112_0042.jpg"), undefined);
  assert.equal(captionFromName("Screenshot 2021-03-04.png"), undefined);
  assert.equal(sectionTitle("a/02_High school"), "High school");
});
