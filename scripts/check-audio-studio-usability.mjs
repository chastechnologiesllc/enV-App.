import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const music = read('src/components/engines/audio-music-studio.tsx');
const liveWeb = read('src/components/engines/music-live-video-studio.tsx');
const musicUi = read('src/components/engines/music-ui.tsx');
const android = read('apps/android/app/src/main/java/com/chastech/env/NativeMusicLiveVideoStudio.kt');
const ios = read('apps/ios/enV/ToolViews.swift');

const checks = [
  ['Music Studio provides goal-first quick start', () => {
    for (const token of ['Music Studio workspace', 'Split stems', 'Practice', 'Mix stems', 'Record vocals', 'Karaoke']) assert.ok(music.includes(token), `Missing quick-start task: ${token}`);
    assert.ok(music.includes('chooseWorkspace(key)') || music.includes('chooseWorkspace(nextMode)'), 'Task selection does not route to the selected workspace.');
  }],
  ['Import zone supports browse and drag/drop', () => {
    for (const token of ['music-studio-import', 'onDragOver=', 'onDrop=', 'Release to import your audio file.', 'aria-describedby="music-import-formats"']) assert.ok(music.includes(token), `Missing import affordance: ${token}`);
  }],
  ['Workspace and task progress have visible and semantic status', () => {
    for (const token of ['Music Studio workspace', 'aria-selected={activeMode === key}', 'Add audio', 'Export', 'ProjectPanel', 'Save Music Studio project', 'Autosaved locally']) assert.ok(music.includes(token) || read('src/components/engines/music-studio-workbench.tsx').includes(token), `Missing orientation/status feature: ${token}`);
    assert.ok(!music.includes('Lead Vox'), 'Fake placeholder DAW tracks must not return.');
    assert.ok(!music.includes('Workflow progress · CheckCircle2'), 'sr-only SEO/test-bait markup must not return.');
  }],
  ['Touch navigation and primary controls meet the 48px web target', () => {
    assert.ok(music.includes('flex gap-2 overflow-x-auto pb-1') && music.includes('min-h-12 min-w-0') && music.includes('STUDIO_TAB_ORDER'), 'Music workspace navigation should be one scrolling row of tabs with at least 48px target height, everyday tasks first.');
    assert.ok(liveWeb.includes('<StepTabs') && musicUi.includes('grid gap-2') && musicUi.includes('min-h-12'), 'Live video navigation should be three step tabs with touch-sized controls.');
    assert.ok(liveWeb.includes('min-h-12 flex-1 justify-center') && musicUi.includes('h-[calc(100dvh-var(--tool-offset,4rem))]') && musicUi.includes('shrink-0'), 'Live video primary actions should be large and stay pinned in the card on mobile.');
  }],
  ['Live web capture explains the next action before permissions', () => {
    for (const token of ['Add song', 'Start camera & mic', 'Start performance', 'Stop & finalize']) assert.ok(liveWeb.includes(token), `Missing capture control label: ${token}`);
  }],
  ['Android native screen includes quick-start and full-width camera controls', () => {
    for (const token of ['Quick start', 'Add a backing track', 'Choose a vocal sound', 'Enable camera & mic', 'modifier = Modifier.fillMaxWidth()', 'height(48.dp)']) assert.ok(android.includes(token), `Missing Android usability feature: ${token}`);
  }],
  ['iOS native screen includes quick-start and full-width camera controls', () => {
    for (const token of ['GroupBox("Quick start")', 'Add a backing track', 'Choose a vocal sound', 'Enable camera & mic', '.frame(maxWidth: .infinity)']) assert.ok(ios.includes(token), `Missing iOS usability feature: ${token}`);
  }],
  ['Visual round uses compact instrument-console headers and optional help', () => {
    for (const token of ['text-cyan-300', 'CapabilityPanel', 'Device profile', 'InstrumentPanel', 'timelineZoom']) assert.ok(music.includes(token) || read('src/components/engines/music-studio-workbench.tsx').includes(token), `Missing Music Studio visual treatment: ${token}`);
    for (const token of ['<TopBar', 'Use audio you own or have permission to perform', '<Sheet title=']) assert.ok(liveWeb.includes(token), `Missing live studio visual treatment: ${token}`);
    for (const token of ["<ToolFrame", "<TopBar", "<ToolBody"]) assert.ok(read('src/components/engines/audio-extra-tools.tsx').includes(token), `Missing utility studio visual treatment: ${token}`);
    for (const token of ['enV · PERFORMANCE', 'showRightsPrivacy', 'Live Video Studio']) assert.ok(android.includes(token), `Missing Android performance-console treatment: ${token}`);
    for (const token of ['enV · PERFORMANCE', 'showRightsPrivacy', 'Record · Monitor · Export WAV']) assert.ok(ios.includes(token), `Missing iOS performance-console treatment: ${token}`);
  }],
  ['Advanced controls remain available instead of being removed', () => {
    for (const token of ['Ten-band graphic EQ', 'Dynamics & output controls', 'My saved sound setups', 'A/B quick compare', 'Open advanced EQ & dynamics', 'Advanced EQ & dynamics']) {
      assert.ok(music.includes(token) || liveWeb.includes(token) || android.includes(token) || ios.includes(token), `Advanced feature no longer discoverable: ${token}`);
    }
  }],
];

for (const [name, run] of checks) {
  run();
  console.log(`PASS ${name}`);
}
console.log(`Audio studio usability checks passed (${checks.length}/${checks.length}).`);
