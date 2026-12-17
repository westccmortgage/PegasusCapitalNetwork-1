import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import audioBriefingHandler, { normalizeFinancialSpeech } from '../netlify/functions/audio-briefing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('audio-briefing normalizes institutional financial shorthand and strips URLs', () => {
  const input = 'In Q3, second-lien volume hit $31.1B while ~$27M bridge deals at 75–100 bps over 10Y Treasury held 1.25x DSCR and 75% LTV across CRE and KYC/AML RWA rails. More at https://housingwire.com/foo and pegasuscapitalnetwork.com/ai-directory.html ↗';
  const out = normalizeFinancialSpeech(input);

  assert.match(out, /third quarter/);
  assert.match(out, /31\.1 billion dollars/);
  assert.match(out, /approximately 27 million dollars/);
  assert.match(out, /75 to 100 basis points/);
  assert.match(out, /10-year Treasury/);
  assert.match(out, /1\.25 times D S C R/);
  assert.match(out, /75% L T V/);
  assert.match(out, /commercial real estate/);
  assert.match(out, /K Y C and A M L/);
  assert.match(out, /real-world asset/);
  assert.doesNotMatch(out, /https?:\/\//);
  assert.doesNotMatch(out, /↗/);
});

test('audio-briefing serverless handler enforces origin and returns 503 tts_unconfigured without keys', async () => {
  const savedEleven = process.env.ELEVENLABS_API_KEY;
  const savedOpenai = process.env.OPENAI_API_KEY;
  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    const optRes = await audioBriefingHandler(new Request('https://pegasuscapitalnetwork.com/api/audio-briefing', {
      method: 'OPTIONS',
      headers: { Origin: 'https://pegasuscapitalnetwork.com' },
    }));
    assert.equal(optRes.status, 200);

    const badOrigin = await audioBriefingHandler(new Request('https://pegasuscapitalnetwork.com/api/audio-briefing', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test', text: 'Sample financial briefing text.' }),
    }));
    assert.equal(badOrigin.status, 403);

    const noKeyRes = await audioBriefingHandler(new Request('https://pegasuscapitalnetwork.com/api/audio-briefing', {
      method: 'POST',
      headers: { Origin: 'https://pegasuscapitalnetwork.com', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'DSCR Briefing', text: 'Institutional DSCR underwriting divides rent by PITIA.' }),
    }));
    assert.equal(noKeyRes.status, 503);
    const payload = await noKeyRes.json();
    assert.equal(payload.ok, false);
    assert.equal(payload.code, 'tts_unconfigured');
  } finally {
    if (savedEleven !== undefined) process.env.ELEVENLABS_API_KEY = savedEleven;
    if (savedOpenai !== undefined) process.env.OPENAI_API_KEY = savedOpenai;
  }
});

test('pegasus-reader.js exposes curricula, scale persistence, night toggle, and toolbar builders', () => {
  const store = new Map();
  const classes = new Set();
  const styleProps = new Map();

  const domStub = {
    documentElement: {
      lang: 'en',
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, force) => {
          const on = force === undefined ? !classes.has(c) : !!force;
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      style: {
        setProperty: (k, v) => styleProps.set(k, v),
      },
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };

  const sandbox = {
    window: {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
      },
      addEventListener: () => {},
    },
    document: domStub,
    CSS: { escape: (s) => String(s) },
    Map,
    Set,
    AbortController,
    setTimeout,
    clearInterval,
  };
  sandbox.window.document = domStub;

  const src = fs.readFileSync(path.join(ROOT, 'js', 'pegasus-reader.js'), 'utf8');
  vm.runInNewContext(src, sandbox);

  const R = sandbox.window.PegReader;
  assert.ok(R, 'PegReader attached to window');
  assert.equal(R.CURRICULA['capital-academy'].modules.length, 6);
  assert.equal(R.CURRICULA['education'].modules.length, 4);
  assert.equal(R.CURRICULA['rwa-education'].modules.length, 4);

  R.enableReaderPage();
  assert.ok(classes.has('peg-reader-page'));
  assert.equal(R.getScale(), 1);
  assert.equal(R.isNight(), false);

  R.applyScale(1.12);
  assert.equal(R.getScale(), 1.12);
  assert.equal(styleProps.get('--peg-read-scale'), '1.12');

  R.applyNight(true);
  assert.equal(R.isNight(), true);
  assert.ok(classes.has('peg-night'));

  const flagshipHTML = R.renderFlagshipAcademyPage('capital-academy');
  assert.match(flagshipHTML, /class="peg-ac-hero"/);
  assert.match(flagshipHTML, /class="peg-ac-pcard"/);
  assert.match(flagshipHTML, /class="peg-ac-cta"/);
  assert.match(flagshipHTML, /data-peg-act="listen-start"/);
  assert.match(flagshipHTML, /data-peg-act="font-dec"/);
  assert.match(flagshipHTML, /data-peg-act="font-inc"/);
  assert.match(flagshipHTML, /data-peg-act="night-toggle"/);
  assert.match(flagshipHTML, /Educational &amp; Marketplace Notice/);
});

test('reader features and Inter flagship typography are strictly scoped to educational & feed pages', () => {
  const academyPages = ['capital-academy.html', 'education.html', 'rwa-education.html'];
  for (const file of academyPages) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(html, /family=Inter:/, `${file} should load Inter flagship typography`);
    assert.doesNotMatch(html, /IBM\+Plex\+Serif/, `${file} should not load legacy IBM Plex Serif`);
    assert.match(html, /renderFlagshipAcademyPage/, `${file} should mount flagship Academy layout`);
  }

  const readerPages = [...academyPages, 'feed.html'];
  for (const file of readerPages) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(html, /\/js\/pegasus-reader\.js/, `${file} should load pegasus-reader.js`);
    assert.match(html, /peg-reader-page/, `${file} should hydrate peg-reader-page class`);
  }

  const untouchedPages = ['index.html', 'lending-programs.html', 'calculators.html', 'find-a-lender.html'];
  for (const file of untouchedPages) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.doesNotMatch(html, /pegasus-reader\.js/, `${file} must remain untouched`);
  }
});
