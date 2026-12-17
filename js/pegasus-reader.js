/* ============================================================================
   PEGASUS CAPITAL NETWORK — Institutional Reader & Audio Briefing Engine
   Scoped strictly to reading & educational surfaces (Capital Academy,
   Education Hub, RWA Education, and long analytical posts in Network Feed).
   Provides:
     1. "Listen" Audio Briefing (Neural TTS via /api/audio-briefing with
        instant fallback to natural sentence-chunked speech + financial
        abbreviation pronunciation normalizer).
     2. Typography scale (A− / 100% / A+) scoped to .peg-readable content.
     3. Night Mode toggle built on Pegasus .peg-dark institutional tokens.
   ============================================================================ */
(function () {
  'use strict';

  var SCALE_KEY = 'peg_reader_scale';
  var NIGHT_KEY = 'peg_reader_night';
  var SPEED_KEY = 'peg_reader_speed';
  var SCALES = [0.92, 1, 1.12, 1.25];
  var SPEEDS = [1, 1.25, 1.5];

  var neuralStatus = 'unknown'; // 'unknown' | 'available' | 'unavailable'
  var audioCache = new Map();
  var activeSession = null;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getStored(key, fallback) {
    try {
      var v = window.localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function setStored(key, val) {
    try {
      window.localStorage.setItem(key, String(val));
    } catch (e) {
      /* ignore private-mode quota errors */
    }
  }

  function getScale() {
    var raw = parseFloat(getStored(SCALE_KEY, '1'));
    for (var i = 0; i < SCALES.length; i++) {
      if (Math.abs(SCALES[i] - raw) < 0.02) return SCALES[i];
    }
    return 1;
  }

  function getSpeed() {
    var raw = parseFloat(getStored(SPEED_KEY, '1'));
    for (var i = 0; i < SPEEDS.length; i++) {
      if (Math.abs(SPEEDS[i] - raw) < 0.02) return SPEEDS[i];
    }
    return 1;
  }

  function isNight() {
    return getStored(NIGHT_KEY, '0') === '1';
  }

  function applyScale(scale) {
    var s = SCALES.indexOf(scale) >= 0 ? scale : 1;
    setStored(SCALE_KEY, s);
    document.documentElement.style.setProperty('--peg-read-scale', String(s));
    var pct = Math.round(s * 100) + '%';
    var idx = SCALES.indexOf(s);
    document.querySelectorAll('[data-peg-scale-val]').forEach(function (el) {
      el.textContent = pct;
    });
    document.querySelectorAll('[data-peg-act="font-dec"]').forEach(function (btn) {
      btn.disabled = idx <= 0;
    });
    document.querySelectorAll('[data-peg-act="font-inc"]').forEach(function (btn) {
      btn.disabled = idx >= SCALES.length - 1;
    });
  }

  function applyNight(on) {
    var flag = !!on;
    setStored(NIGHT_KEY, flag ? '1' : '0');
    document.documentElement.classList.toggle('peg-night', flag);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', flag ? '#091420' : '#08111C');
    document.querySelectorAll('[data-peg-act="night-toggle"]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', flag ? 'true' : 'false');
      btn.classList.toggle('on', flag);
      var lbl = btn.querySelector('.peg-rb-night-lbl');
      var ico = btn.querySelector('.peg-rb-night-ico');
      if (lbl) lbl.textContent = flag ? 'Light' : 'Night';
      if (ico) ico.innerHTML = flag ? sunSVG() : moonSVG();
    });
  }

  function enableReaderPage() {
    document.documentElement.classList.add('peg-reader-page');
    applyScale(getScale());
    applyNight(isNight());
  }

  function stepScale(delta) {
    var cur = getScale();
    var idx = SCALES.indexOf(cur);
    if (idx < 0) idx = 1;
    var next = SCALES[Math.max(0, Math.min(SCALES.length - 1, idx + delta))];
    applyScale(next);
  }

  /* ── Financial Speech Normalizer ───────────────────────────────────────── */
  function normalizeSpeech(raw) {
    var s = String(raw || '');
    s = s.replace(/https?:\/\/\S+/gi, '');
    s = s.replace(/\bpegasuscapitalnetwork\.com\/\S*/gi, 'Pegasus Capital Network');
    s = s.replace(/\bwww\.[a-z0-9.-]+\.[a-z]{2,}\S*/gi, '');
    s = s.replace(/[↗→←↔✦◈◎◆⬢▦◉⟡★♥♡💬📷🔗]/g, ' ');
    s = s.replace(/^\s*[•·▪▸\-–—]\s+/gm, '');
    s = s.replace(/\s*[·|]\s*/g, ', ');
    s = s.replace(/~\s*\$/g, 'approximately $');
    s = s.replace(/\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*([TBMK])\b/gi, function (_, num, unit) {
      var map = { t: 'trillion', b: 'billion', m: 'million', k: 'thousand' };
      return num.replace(/,/g, '') + ' ' + map[unit.toLowerCase()] + ' dollars';
    });
    s = s.replace(/\$\s*(\d+(?:,\d{3})+(?:\.\d+)?)\b/g, '$1 dollars');
    s = s.replace(/\b(\d+)\s*[–-]\s*(\d+)\s*bps\b/gi, '$1 to $2 basis points');
    s = s.replace(/\b(\d+(?:\.\d+)?)\s*bps\b/gi, '$1 basis points');
    s = s.replace(/\b(2|3|5|7|10|15|20|30)Y\b/g, '$1-year');
    s = s.replace(/\b(1|3|6|12)M\s+T-Bill/gi, '$1-month Treasury Bill');
    s = s.replace(/\bQ1\b/g, 'first quarter');
    s = s.replace(/\bQ2\b/g, 'second quarter');
    s = s.replace(/\bQ3\b/g, 'third quarter');
    s = s.replace(/\bQ4\b/g, 'fourth quarter');
    s = s.replace(/\b(\d+\.\d+)x\b/gi, '$1 times');

    var pairs = [
      [/\bDSCR\b/g, 'D S C R'],
      [/\bLTV\b/g, 'L T V'],
      [/\bLTC\b/g, 'L T C'],
      [/\bARV\b/g, 'A R V'],
      [/\bDTI\b/g, 'D T I'],
      [/\bNOI\b/g, 'N O I'],
      [/\bPITIA\b/g, 'P I T I A'],
      [/\bBRRRR\b/g, 'B R R R R'],
      [/\bHMDA\b/g, 'H M D A'],
      [/\bCFPB\b/g, 'C F P B'],
      [/\bFHA\b/g, 'F H A'],
      [/\bUSDA\b/g, 'U S D A'],
      [/\bSBA\b/g, 'S B A'],
      [/\bCRE\b/g, 'commercial real estate'],
      [/\bRWA\b/g, 'real-world asset'],
      [/\bRWAs\b/g, 'real-world assets'],
      [/\bKYC\/AML\b/gi, 'K Y C and A M L'],
      [/\bKYC\b/g, 'K Y C'],
      [/\bAML\b/g, 'A M L'],
      [/\bMLO\b/g, 'M L O'],
      [/\bMSR\b/g, 'M S R'],
      [/\bMSAs\b/g, 'M S As'],
      [/\bGSEs\b/g, 'G S Es'],
      [/\bSPV\b/g, 'S P V'],
      [/\bMW\b/g, 'megawatts']
    ];
    for (var i = 0; i < pairs.length; i++) {
      s = s.replace(pairs[i][0], pairs[i][1]);
    }
    return s.replace(/\s+/g, ' ').trim();
  }

  function estimateMinutes(text) {
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '1 min';
    var words = clean.split(' ').length;
    var mins = Math.max(1, Math.round(words / 155));
    return mins + ' min';
  }

  function fmtTime(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function splitSentences(text) {
    var parts = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text];
    var chunks = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      if (p.length <= 220) {
        chunks.push(p);
      } else {
        var sub = p.split(/,\s+|;\s+/);
        var buf = '';
        for (var j = 0; j < sub.length; j++) {
          var cand = buf ? buf + ', ' + sub[j] : sub[j];
          if (cand.length > 220 && buf) {
            chunks.push(buf);
            buf = sub[j];
          } else {
            buf = cand;
          }
        }
        if (buf) chunks.push(buf);
      }
    }
    return chunks.length ? chunks : [text];
  }

  function pickNaturalVoice() {
    if (!window.speechSynthesis || !window.speechSynthesis.getVoices) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    var docLang = (document.documentElement.lang || 'en').toLowerCase().split('-')[0];
    var best = null;
    var bestScore = -999;
    for (var i = 0; i < voices.length; i++) {
      var v = voices[i];
      var vLang = String(v.lang || '').toLowerCase();
      if (vLang.indexOf(docLang) !== 0) continue;
      var score = 0;
      var nm = String(v.name || '');
      if (/Natural|Neural|Online|Enhanced|Premium/i.test(nm)) score += 45;
      if (/Google US English|Microsoft Andrew|Microsoft Brian|Microsoft Ava|Daniel|Samantha|Alex/i.test(nm)) score += 30;
      if (vLang === 'en-us' || vLang === 'en-gb') score += 12;
      if (!v.localService) score += 8;
      if (/Compact|espeak|Festival/i.test(nm)) score -= 25;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  /* ── Icons ─────────────────────────────────────────────────────────────── */
  function waveSVG() {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/></svg>';
  }
  function pauseSVG() {
    return '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
  }
  function stopSVG() {
    return '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';
  }
  function moonSVG() {
    return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  }
  function sunSVG() {
    return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  }

  /* ── UI Builders ───────────────────────────────────────────────────────── */
  function listenControlsHTML(id, durationLabel, compact) {
    var spd = getSpeed();
    return (
      '<div class="peg-listen-wrap' + (compact ? ' compact' : '') + '" data-peg-listen-id="' + esc(id) + '">' +
        '<button type="button" class="peg-rb-btn peg-rb-listen" data-peg-act="listen-start" data-target="' + esc(id) + '" aria-label="Listen to audio briefing">' +
          '<span class="peg-rb-ic">' + waveSVG() + '</span>' +
          '<span class="peg-rb-listen-txt">Listen</span>' +
          (durationLabel ? '<span class="peg-rb-dur">· ' + esc(durationLabel) + '</span>' : '') +
        '</button>' +
        '<div class="peg-rb-player" hidden>' +
          '<button type="button" class="peg-rb-pbtn" data-peg-act="listen-toggle" data-target="' + esc(id) + '" aria-label="Pause or resume audio">' + pauseSVG() + '</button>' +
          '<button type="button" class="peg-rb-pbtn" data-peg-act="listen-stop" data-target="' + esc(id) + '" aria-label="Stop audio">' + stopSVG() + '</button>' +
          '<div class="peg-rb-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="peg-rb-fill"></div></div>' +
          '<span class="peg-rb-time">0:00</span>' +
          '<button type="button" class="peg-rb-spd" data-peg-act="listen-speed" data-target="' + esc(id) + '" title="Playback speed">' + spd + '×</button>' +
        '</div>' +
      '</div>'
    );
  }

  function prefsClusterHTML() {
    var s = getScale();
    var pct = Math.round(s * 100) + '%';
    var idx = SCALES.indexOf(s);
    var night = isNight();
    return (
      '<div class="peg-rb-prefs" role="group" aria-label="Reading preferences">' +
        '<div class="peg-rb-font" role="group" aria-label="Text size">' +
          '<button type="button" class="peg-rb-fbtn" data-peg-act="font-dec" aria-label="Decrease text size"' + (idx <= 0 ? ' disabled' : '') + '>A−</button>' +
          '<button type="button" class="peg-rb-fval" data-peg-act="font-reset" data-peg-scale-val title="Reset text size to 100%">' + pct + '</button>' +
          '<button type="button" class="peg-rb-fbtn" data-peg-act="font-inc" aria-label="Increase text size"' + (idx >= SCALES.length - 1 ? ' disabled' : '') + '>A+</button>' +
        '</div>' +
        '<button type="button" class="peg-rb-btn peg-rb-night' + (night ? ' on' : '') + '" data-peg-act="night-toggle" aria-pressed="' + (night ? 'true' : 'false') + '" aria-label="Toggle night reading theme">' +
          '<span class="peg-rb-night-ico">' + (night ? sunSVG() : moonSVG()) + '</span>' +
          '<span class="peg-rb-night-lbl">' + (night ? 'Light' : 'Night') + '</span>' +
        '</button>' +
      '</div>'
    );
  }

  function toolbarHTML(opts) {
    var o = opts || {};
    var id = o.id || 'peg-briefing-main';
    var dur = o.duration || (o.text ? estimateMinutes(o.text) : '2 min');
    var showListen = o.listen !== false;
    return (
      '<div class="peg-reader-bar' + (o.compact ? ' peg-reader-bar--compact' : '') + '" role="region" aria-label="Article reader controls">' +
        (showListen
          ? listenControlsHTML(id, dur, false)
          : '<div class="peg-rb-label"><span class="peg-rb-dot"></span>Reader View</div>') +
        prefsClusterHTML() +
      '</div>'
    );
  }

  function listenPillHTML(opts) {
    var o = opts || {};
    var id = o.id || 'post';
    var dur = o.duration || (o.text ? estimateMinutes(o.text) : '1 min');
    return listenControlsHTML(id, dur, true);
  }

  /* ── Playback State & Controller ───────────────────────────────────────── */
  var sourcesRegistry = new Map();

  function registerSource(id, payload) {
    if (!id || !payload) return;
    sourcesRegistry.set(String(id), {
      title: payload.title || '',
      text: payload.text || ''
    });
  }

  function getWrap(id) {
    return document.querySelector('[data-peg-listen-id="' + CSS.escape(String(id)) + '"]');
  }

  function updatePlayerUI(id, state) {
    var wrap = getWrap(id);
    if (!wrap) return;
    var startBtn = wrap.querySelector('[data-peg-act="listen-start"]');
    var player = wrap.querySelector('.peg-rb-player');
    var toggleBtn = wrap.querySelector('[data-peg-act="listen-toggle"]');
    var fill = wrap.querySelector('.peg-rb-fill');
    var prog = wrap.querySelector('.peg-rb-prog');
    var timeEl = wrap.querySelector('.peg-rb-time');
    var spdBtn = wrap.querySelector('[data-peg-act="listen-speed"]');

    if (state.mode === 'idle') {
      if (startBtn) {
        startBtn.hidden = false;
        startBtn.disabled = false;
      }
      if (player) player.hidden = true;
      wrap.classList.remove('is-playing', 'is-paused', 'is-loading');
      return;
    }

    if (startBtn) startBtn.hidden = true;
    if (player) player.hidden = false;
    wrap.classList.toggle('is-loading', state.mode === 'loading');
    wrap.classList.toggle('is-playing', state.mode === 'playing');
    wrap.classList.toggle('is-paused', state.mode === 'paused');

    if (toggleBtn) {
      toggleBtn.innerHTML = state.mode === 'paused' ? waveSVG() : pauseSVG();
      toggleBtn.disabled = state.mode === 'loading';
    }
    var pct = Math.max(0, Math.min(100, Math.round(state.progress || 0)));
    if (fill) fill.style.width = pct + '%';
    if (prog) prog.setAttribute('aria-valuenow', String(pct));
    if (timeEl) timeEl.textContent = state.label || '0:00';
    if (spdBtn) spdBtn.textContent = (state.speed || getSpeed()) + '×';
  }

  function stopActive() {
    if (!activeSession) return;
    var prev = activeSession;
    activeSession = null;
    prev.cancelled = true;
    if (prev.abort) {
      try { prev.abort.abort(); } catch (e) { /* ignore */ }
    }
    if (prev.audio) {
      try {
        prev.audio.pause();
        prev.audio.removeAttribute('src');
      } catch (e) { /* ignore */ }
    }
    if (prev.engine === 'speech' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
    if (prev.timer) clearInterval(prev.timer);
    updatePlayerUI(prev.id, { mode: 'idle' });
  }

  async function tryNeuralAudio(title, text, signal) {
    if (neuralStatus === 'unavailable') return null;
    var cacheKey = (title + '||' + text).slice(0, 4000);
    if (audioCache.has(cacheKey)) return audioCache.get(cacheKey);

    var endpoints = ['/api/audio-briefing', '/.netlify/functions/audio-briefing'];
    for (var i = 0; i < endpoints.length; i++) {
      try {
        var res = await window.fetch(endpoints[i], {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title, text: text }),
          signal: signal
        });
        var ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.indexOf('audio/') === 0) {
          var blob = await res.blob();
          var url = URL.createObjectURL(blob);
          neuralStatus = 'available';
          audioCache.set(cacheKey, url);
          return url;
        }
        if (res.status === 503 || res.status === 501 || res.status === 405 || res.status === 403) {
          neuralStatus = 'unavailable';
          return null;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
      }
    }
    neuralStatus = 'unavailable';
    return null;
  }

  function startSpeechFallback(session, title, text) {
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
      updatePlayerUI(session.id, { mode: 'idle' });
      if (window.Pegasus && window.Pegasus.toast) {
        window.Pegasus.toast('!', 'var(--amber-dim)', 'Audio unavailable', 'Speech playback is not supported in this browser.');
      }
      activeSession = null;
      return;
    }

    try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }

    var combined = normalizeSpeech([title, text].filter(Boolean).join('. '));
    var sentences = splitSentences(combined);
    var totalChars = Math.max(1, combined.length);
    var estTotalSec = Math.max(4, Math.round((combined.split(/\s+/).length / 155) * 60));

    session.engine = 'speech';
    session.sentences = sentences;
    session.index = 0;
    session.charsDone = 0;
    session.totalChars = totalChars;
    session.estTotalSec = estTotalSec;
    session.paused = false;

    function speakIndex(idx) {
      if (session.cancelled || activeSession !== session) return;
      if (idx >= sentences.length) {
        stopActive();
        return;
      }
      session.index = idx;
      var chunk = sentences[idx];
      var u = new window.SpeechSynthesisUtterance(chunk);
      var voice = pickNaturalVoice();
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      } else {
        u.lang = document.documentElement.lang || 'en-US';
      }
      var spd = getSpeed();
      u.rate = Math.min(1.6, Math.max(0.85, spd * 0.98));
      u.pitch = 0.98;

      var baseChars = 0;
      for (var k = 0; k < idx; k++) baseChars += sentences[k].length;

      u.onboundary = function (ev) {
        if (session.cancelled || activeSession !== session) return;
        var cur = baseChars + (ev.charIndex || 0);
        var pct = (cur / totalChars) * 100;
        var elapsed = Math.round((cur / totalChars) * (estTotalSec / getSpeed()));
        var total = Math.max(elapsed, Math.round(estTotalSec / getSpeed()));
        updatePlayerUI(session.id, {
          mode: session.paused ? 'paused' : 'playing',
          progress: pct,
          label: fmtTime(elapsed) + ' / ' + fmtTime(total),
          speed: getSpeed()
        });
      };

      u.onend = function () {
        if (session.cancelled || activeSession !== session || session.restarting) return;
        speakIndex(idx + 1);
      };

      u.onerror = function (ev) {
        if (session.cancelled || session.restarting) return;
        if (ev && (ev.error === 'interrupted' || ev.error === 'canceled')) return;
        stopActive();
      };

      var pctStart = (baseChars / totalChars) * 100;
      var elapsedStart = Math.round((baseChars / totalChars) * (estTotalSec / spd));
      var totalAdj = Math.max(1, Math.round(estTotalSec / spd));
      updatePlayerUI(session.id, {
        mode: 'playing',
        progress: pctStart,
        label: fmtTime(elapsedStart) + ' / ' + fmtTime(totalAdj),
        speed: spd
      });

      session.utterance = u;
      session.speakFromCurrent = function () {
        session.restarting = true;
        try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
        setTimeout(function () {
          session.restarting = false;
          if (!session.cancelled && activeSession === session && !session.paused) {
            speakIndex(session.index);
          }
        }, 40);
      };

      window.speechSynthesis.speak(u);
    }

    if (window.speechSynthesis.getVoices().length === 0) {
      var started = false;
      var onVoices = function () {
        if (started) return;
        started = true;
        window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
        speakIndex(0);
      };
      window.speechSynthesis.addEventListener('voiceschanged', onVoices);
      setTimeout(function () {
        if (!started) {
          started = true;
          window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
          speakIndex(0);
        }
      }, 250);
    } else {
      speakIndex(0);
    }
  }

  async function play(id, explicitPayload) {
    if (explicitPayload) registerSource(id, explicitPayload);
    var src = sourcesRegistry.get(String(id));
    if (!src || (!src.text && !src.title)) return;

    stopActive();

    var abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var session = { id: String(id), abort: abort, cancelled: false, engine: 'loading' };
    activeSession = session;

    updatePlayerUI(id, { mode: 'loading', progress: 0, label: 'Briefing…', speed: getSpeed() });

    var audioUrl = null;
    try {
      audioUrl = await tryNeuralAudio(src.title, src.text, abort ? abort.signal : undefined);
    } catch (err) {
      if (session.cancelled) return;
    }
    if (session.cancelled || activeSession !== session) return;

    if (audioUrl) {
      var audio = new window.Audio(audioUrl);
      session.engine = 'audio';
      session.audio = audio;
      session.paused = false;
      audio.playbackRate = getSpeed();

      audio.addEventListener('timeupdate', function () {
        if (session.cancelled || activeSession !== session) return;
        var dur = audio.duration || 0;
        var cur = audio.currentTime || 0;
        var pct = dur > 0 ? (cur / dur) * 100 : 0;
        updatePlayerUI(id, {
          mode: audio.paused ? 'paused' : 'playing',
          progress: pct,
          label: dur > 0 ? fmtTime(cur) + ' / ' + fmtTime(dur) : fmtTime(cur),
          speed: getSpeed()
        });
      });

      audio.addEventListener('ended', function () {
        if (activeSession === session) stopActive();
      });

      audio.addEventListener('error', function () {
        if (session.cancelled || activeSession !== session) return;
        startSpeechFallback(session, src.title, src.text);
      });

      try {
        await audio.play();
        updatePlayerUI(id, { mode: 'playing', progress: 0, label: '0:00', speed: getSpeed() });
        return;
      } catch (playErr) {
        if (session.cancelled || activeSession !== session) return;
      }
    }

    startSpeechFallback(session, src.title, src.text);
  }

  function togglePause(id) {
    if (!activeSession || activeSession.id !== String(id)) {
      play(id);
      return;
    }
    if (activeSession.engine === 'audio' && activeSession.audio) {
      if (activeSession.audio.paused) {
        activeSession.audio.play();
        updatePlayerUI(id, {
          mode: 'playing',
          progress: activeSession.audio.duration ? (activeSession.audio.currentTime / activeSession.audio.duration) * 100 : 0,
          label: fmtTime(activeSession.audio.currentTime) + (activeSession.audio.duration ? ' / ' + fmtTime(activeSession.audio.duration) : ''),
          speed: getSpeed()
        });
      } else {
        activeSession.audio.pause();
        updatePlayerUI(id, {
          mode: 'paused',
          progress: activeSession.audio.duration ? (activeSession.audio.currentTime / activeSession.audio.duration) * 100 : 0,
          label: fmtTime(activeSession.audio.currentTime) + (activeSession.audio.duration ? ' / ' + fmtTime(activeSession.audio.duration) : ''),
          speed: getSpeed()
        });
      }
      return;
    }

    if (activeSession.engine === 'speech' && window.speechSynthesis) {
      if (activeSession.paused) {
        activeSession.paused = false;
        window.speechSynthesis.resume();
        // Safari/mobile safety: if speechSynthesis is no longer speaking after resume, restart current sentence
        setTimeout(function () {
          if (activeSession && activeSession.engine === 'speech' && !activeSession.paused && !window.speechSynthesis.speaking && activeSession.speakFromCurrent) {
            activeSession.speakFromCurrent();
          }
        }, 90);
        updatePlayerUI(id, { mode: 'playing', progress: (activeSession.index / Math.max(1, activeSession.sentences.length)) * 100, label: 'Playing', speed: getSpeed() });
      } else {
        activeSession.paused = true;
        window.speechSynthesis.pause();
        updatePlayerUI(id, { mode: 'paused', progress: (activeSession.index / Math.max(1, activeSession.sentences.length)) * 100, label: 'Paused', speed: getSpeed() });
      }
    }
  }

  function cycleSpeed(id) {
    var cur = getSpeed();
    var idx = SPEEDS.indexOf(cur);
    var next = SPEEDS[(idx + 1) % SPEEDS.length];
    setStored(SPEED_KEY, next);
    document.querySelectorAll('[data-peg-act="listen-speed"]').forEach(function (b) {
      b.textContent = next + '×';
    });
    if (activeSession && (!id || activeSession.id === String(id))) {
      if (activeSession.engine === 'audio' && activeSession.audio) {
        activeSession.audio.playbackRate = next;
      } else if (activeSession.engine === 'speech' && !activeSession.paused && activeSession.speakFromCurrent) {
        activeSession.speakFromCurrent();
      }
    }
  }

  /* ── Delegated Event Wiring ────────────────────────────────────────────── */
  function bindEvents() {
    if (window.__pegReaderBound) return;
    window.__pegReaderBound = true;

    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-peg-act]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-peg-act');
      var target = btn.getAttribute('data-target');

      if (act === 'font-dec') {
        e.preventDefault();
        stepScale(-1);
      } else if (act === 'font-inc') {
        e.preventDefault();
        stepScale(1);
      } else if (act === 'font-reset') {
        e.preventDefault();
        applyScale(1);
      } else if (act === 'night-toggle') {
        e.preventDefault();
        applyNight(!isNight());
      } else if (act === 'listen-start' && target) {
        e.preventDefault();
        play(target);
      } else if (act === 'listen-toggle' && target) {
        e.preventDefault();
        togglePause(target);
      } else if (act === 'listen-stop') {
        e.preventDefault();
        stopActive();
      } else if (act === 'listen-speed') {
        e.preventDefault();
        cycleSpeed(target);
      } else if (act === 'academy-select') {
        e.preventDefault();
        var deck = btn.getAttribute('data-deck');
        var idx = parseInt(btn.getAttribute('data-idx') || '0', 10) || 0;
        selectAcademyModule(deck, idx);
      }
    });

    window.addEventListener('pagehide', stopActive);
    window.addEventListener('beforeunload', stopActive);
  }

  /* ── Curated Practitioner Lessons for Academy & Education Pages ────────── */
  var CURRICULA = {
    'capital-academy': {
      eyebrow: 'Capital Academy · Briefings',
      heading: 'Structured Capital Modules',
      sub: 'Practitioner-level briefings on real estate leverage, private credit, infrastructure, and capital structure. Listen or adjust reading comfort above each lesson.',
      modules: [
        {
          id: 'ca-01-dscr',
          code: 'Module 01',
          tag: 'Income Property Credit',
          title: 'DSCR & Cash-Flow Underwriting Fundamentals',
          metrics: [['1.20x–1.25x', 'Standard DSCR Tier'], ['75%–80%', 'Typical Max LTV'], ['PITIA', 'Full Debt Service Basis']],
          body: [
            'Debt Service Coverage Ratio, or DSCR, measures whether an income-producing property generates enough gross rental income to cover its monthly debt obligations without relying on the borrower’s personal tax returns or W-2 wage history. In private and non-QM real estate lending, lenders divide verified monthly market rent or executed lease rent by full monthly PITIA — principal, interest, property taxes, hazard insurance, and association dues.',
            'A ratio of 1.00x means property revenue equals debt service dollar for dollar. Most institutional private lenders price their best rate tiers at 1.20x to 1.25x DSCR or higher, while select programs permit sub-1.00x ratios when offset by lower loan-to-value leverage, six to twelve months of liquid cash reserves, and strong borrower credit history.',
            'Before submitting a DSCR scenario to lenders on Pegasus, stress-test taxes and insurance at post-acquisition reassessment levels rather than the seller’s historical tax bill, and confirm how prepayment step-downs — such as 5-4-3-2-1 or 3-2-1 structures — align with your planned hold or refinance horizon.'
          ],
          takeaway: 'Always underwrite DSCR using post-closing property taxes, realistic insurance quotes, and appraiser market-rent schedules (Form 1007) before locking leverage.'
        },
        {
          id: 'ca-02-bridge',
          code: 'Module 02',
          tag: 'Transitional Capital',
          title: 'Bridge, Fix-and-Flip & Rehab Leverage (LTC vs. LTV vs. ARV)',
          metrics: [['80%–90%', 'Purchase LTC Range'], ['65%–75%', 'Max ARV Ceiling'], ['Reimbursed', 'Holdback Draw Basis']],
          body: [
            'Short-term bridge and rehabilitation loans are underwritten across three distinct ratios: Loan-to-Cost on purchase, total Loan-to-Cost including renovation budget, and Loan-to-After-Repair-Value, or ARV. Lenders enforce whichever ceiling is more conservative so the capital stack preserves protective equity even if market comps soften during construction.',
            'Construction funds are rarely disbursed at closing. Instead, the renovation allocation sits in a lender holdback and is released in arrears across verified draw milestones. Each draw typically requires an independent construction draw inspection confirming completed line items on site, photographic evidence, and signed contractor lien waivers.',
            'Because bridge debt carries twelve- to twenty-four-month maturities and interest-only payments, sponsors must maintain working liquidity to fund the first renovation stage prior to draw reimbursement and build a three- to six-month timeline buffer ahead of permanent takeout or sale.'
          ],
          takeaway: 'Match your initial working-capital reserve to the largest single phase of your draw schedule, because rehab draws reimburse completed work in arrears.'
        },
        {
          id: 'ca-03-construction',
          code: 'Module 03',
          tag: 'Development Finance',
          title: 'Ground-Up Construction & The Multi-Layer Capital Stack',
          metrics: [['55%–70%', 'Senior Debt LTC'], ['15%–35%', 'Sponsor & JV Equity'], ['Monthly', 'Inspected Draw Cycle']],
          body: [
            'Ground-up development organizes capital by priority of repayment. Senior construction debt sits in first-lien position at the lowest cost of capital, followed when needed by mezzanine debt or preferred equity, with common equity from the sponsor and joint-venture partners absorbing first-loss execution risk in exchange for upside participation.',
            'Before closing a ground-up facility, credit committees scrutinize entitlement finality, stamped architectural plans, fixed-price or guaranteed-maximum-price general contractor contracts, contingency reserves of five to ten percent of hard costs, and interest reserves sized to carry the loan through certificate of occupancy and lease-up.',
            'Clear sponsor alignment — demonstrated through cash equity co-investment, verifiable track record on comparable builds, and transparent monthly draw reporting — remains the decisive factor separating bankable construction files from stalled land plays.'
          ],
          takeaway: 'Senior construction lenders fund shovel-ready execution: entitled land, bonded or vetted GCs, realistic contingencies, and aligned sponsor equity.'
        },
        {
          id: 'ca-04-sba',
          code: 'Module 04',
          tag: 'Operating Business & M&A',
          title: 'SBA 7(a), 504 & Franchise Acquisition Financing',
          metrics: [['10%–15%', 'Typical Equity Injection'], ['10–25 Yrs', 'Amortization Horizon'], ['1.15x+', 'Operating Cash DSCR']],
          body: [
            'Acquiring an established operating business or multi-unit franchise relies on historical enterprise cash flow rather than real estate collateral alone. SBA 7(a) loans commonly finance goodwill, equipment, working capital, and business acquisitions over ten-year terms, while SBA 504 structures pair a conventional first mortgage with a long-term fixed-rate debenture for owner-occupied real estate and heavy equipment.',
            'Underwriters reconstruct seller discretionary earnings and EBITDA from three years of federal tax returns, stripping out one-time expenses while deducting a realistic replacement manager salary. Equity injection typically ranges from ten to fifteen percent of total project cost; a portion of a seller note may count toward equity only when placed on full standby for the rules required by the lender.',
            'Buyers comparing zero-commission franchise resales or succession opportunities should verify franchisor transfer approval timelines, working-capital seasonality, and lease assignment terms before signing a binding purchase agreement.'
          ],
          takeaway: 'Underwrite business acquisitions from filed tax returns — not pro-forma broker add-backs — and size post-closing working capital separately from down payment equity.'
        },
        {
          id: 'ca-05-infra',
          code: 'Module 05',
          tag: 'Energy & AI Infrastructure',
          title: 'Powered Land, Utility Capacity & Data-Center Project Finance',
          metrics: [['75–300+ MW', 'Hyperscale Site Demand'], ['160+ Wks', 'Large Transformer Lead'], ['Signed Paper', 'Utility Will-Serve Proof']],
          body: [
            'Modern AI compute and industrial deployment have shifted the bottleneck of infrastructure development from raw acreage to energized megawatts. Institutional tenants and modular data-center operators evaluate sites primarily by verified utility interconnection agreements, substation proximity, redundant fiber paths, water cooling availability, and firm energization dates.',
            'Because high-voltage transformers and grid upgrades carry multi-year procurement lead times, land parcels backed only by speculative inquiry letters trade at a steep discount to entitled sites holding executed utility capacity commitments or behind-the-meter generation permits.',
            'Whether structuring a long-term ground lease, equipment purchase, or joint-venture development, counterparties verify chain of control, interconnection queue position, zoning permits, and fee-sharing agreements upfront before entering diligence.'
          ],
          takeaway: 'In powered-land transactions, verified utility paper and firm energization timelines define bankable value — always distinguish direct owner control from brokered speculation.'
        },
        {
          id: 'ca-06-rwa',
          code: 'Module 06',
          tag: 'Digital & Legal Architecture',
          title: 'Real-World Assets (RWA) & Regulated Structure Fundamentals',
          metrics: [['SPV / LLC', 'Underlying Asset Holder'], ['KYC / AML', 'Mandatory Onboarding'], ['Transfer Agent', 'Cap-Table Registry']],
          body: [
            'Tokenizing a real-world asset does not alter its underlying legal classification. When an interest in real estate equity or private credit is represented digitally on blockchain rails, the instrument generally remains a security governed by applicable securities laws, registration exemptions such as Regulation D or Regulation S, and statutory holding-period restrictions.',
            'In institutional practice, title to the property or loan note resides inside a dedicated Special Purpose Vehicle, such as a Delaware LLC or statutory trust. Digital tokens represent recorded membership interests or notes of that SPV, enforced through smart-contract allowlists tied to KYC, AML, sanctions screening, and accredited-investor verification.',
            'Any compliant RWA initiative coordinates qualified securities counsel, licensed broker-dealers or placement agents where required, regulated custodians, and registered transfer agents — technology modernizes recordkeeping, while legal compliance governs every transfer.'
          ],
          takeaway: 'A digital token is a ledger representation, not a shortcut around securities law: the legal wrapper, exemptions, and transfer restrictions govern the asset.'
        }
      ]
    },
    'education': {
      eyebrow: 'Practitioner Guides · Reader',
      heading: 'In-Depth Financing Playbooks',
      sub: 'Select any guide below to listen via Audio Briefing, scale typography for comfortable study, or switch to institutional Night Mode.',
      modules: [
        {
          id: 'ed-01-dscr-portfolio',
          code: 'Guide 01',
          tag: 'Rental Portfolios',
          title: 'Structuring Single-Asset & Blanket DSCR Rental Loans',
          metrics: [['30-Yr Fixed', 'Core Term Option'], ['1–10+ Units', 'Single or Portfolio'], ['LLC / Entity', 'Business-Purpose Vesting']],
          body: [
            'Active rental operators choose between single-asset DSCR mortgages and cross-collateralized blanket portfolio loans depending on disposition flexibility. Single-asset loans isolate each property so you can sell or refinance one door without triggering partial-release clauses across the rest of your portfolio.',
            'Blanket DSCR facilities aggregate five to fifty properties under one closing, reducing repeat legal and title fees while requiring partial-release premiums — often 110% to 120% of allocated loan balance — whenever an individual asset is sold.',
            'Before locking rate and points, compare yield-maintenance vs. step-down prepayment penalties against your five-year portfolio plan.'
          ],
          takeaway: 'Choose single-asset DSCR notes when you want clean individual exit flexibility; reserve blanket loans for stabilized long-term holds.'
        },
        {
          id: 'ed-02-flip-discipline',
          code: 'Guide 02',
          tag: 'Fix & Flip Execution',
          title: 'ARV Comps, Scope Creep & Draw Schedule Discipline',
          metrics: [['0.5 Mi', 'Ideal Comp Radius'], ['10%–15%', 'Hard-Cost Contingency'], ['48–72 Hrs', 'Typical Inspection Turn']],
          body: [
            'Most fix-and-flip margin erosion occurs before demolition begins — through optimistic After-Repair-Value comps that cross school districts, arterial roads, or architectural tiers. Institutional appraisers weight closed sales from the prior ninety days within the same micro-neighborhood.',
            'Align your contractor’s payment milestones directly with your lender’s draw inspection schedule so capital flows smoothly as framing, mechanicals, drywall, and finishes pass physical verification.',
            'Keep at least ten to fifteen percent hard-cost contingency liquid alongside six months of interest carry so unexpected structural or permit delays never force a distressed sale.'
          ],
          takeaway: 'Anchor ARV to conservative closed comps within a half-mile radius and synchronize contractor milestones with lender draw inspections.'
        },
        {
          id: 'ed-03-private-vs-bank',
          code: 'Guide 03',
          tag: 'Credit Channels',
          title: 'Private Credit Funds vs. Bank Balance-Sheet Lending',
          metrics: [['7–21 Days', 'Private Bridge Close'], ['45–75 Days', 'Bank Committee Cycle'], ['Asset-First', 'Private Credit Focus']],
          body: [
            'Commercial banks offer the lowest coupon cost because they fund loans with low-cost customer deposits, but regulatory risk weights, global borrower DTI tests, and quarterly credit committees extend closing timelines to two or three months.',
            'Private debt funds and bridge lenders price 200 to 450 basis points higher than bank debt in exchange for speed, asset-centric underwriting, renovation holdbacks, and certainty of execution on transitional or non-stabilized properties.',
            'Experienced sponsors treat private credit as a time-arbitrage tool: capture and stabilize the asset quickly, then refinance into bank or agency permanent debt once occupancy and trailing NOI season.'
          ],
          takeaway: 'Compare lenders on total return on time and execution certainty — not coupon rate alone — when acquiring transitional assets.'
        },
        {
          id: 'ed-04-cre-bridge',
          code: 'Guide 04',
          tag: 'Commercial Real Estate',
          title: 'Commercial Bridge-to-Permanent Execution & Debt Yield',
          metrics: [['9%–11%+', 'Target Exit Debt Yield'], ['1.25x+', 'Stabilized CRE DSCR'], ['Cap + Reserve', 'Floating-Rate Protection']],
          body: [
            'In multifamily, retail, industrial, and mixed-use commercial lending, institutional underwriters look beyond LTV and DSCR to Debt Yield — calculated as Net Operating Income divided by total loan amount — because Debt Yield is immune to temporary interest-rate swings or cap-rate compression.',
            'When taking floating-rate SOFR bridge debt to reposition a commercial asset, confirm interest-rate cap costs, extension test hurdles, and realistic takeout Debt Yield requirements at today’s Treasury rates rather than assuming future rate cuts.',
            'Document tenant estoppels, weighted-average lease term, and capital-expenditure budgets cleanly in your deal dossier before approaching institutional credit desks.'
          ],
          takeaway: 'Size commercial bridge loans backward from a conservative takeout Debt Yield so your permanent refinance exit works even if rates stay elevated.'
        }
      ]
    },
    'rwa-education': {
      eyebrow: 'RWA Frameworks · Reader',
      heading: 'Compliance-First RWA Briefings',
      sub: 'Educational briefings on legal wrappers, investor verification, and regulated participants across real-world asset infrastructure. Listen or adjust reading view below.',
      modules: [
        {
          id: 'rwa-01-wrappers',
          code: 'Framework 01',
          tag: 'Legal Architecture',
          title: 'SPVs, Title Custody & Why Real Property Stays Off-Chain',
          metrics: [['County Deed', 'Real Property Title'], ['Delaware LLC', 'Common SPV Wrapper'], ['On-Chain', 'Cap-Table & Transfer Log']],
          body: [
            'In U.S. real estate jurisdictions, legal title to land and buildings is recorded at the county recorder’s office, not on a blockchain. Compliant tokenization structures therefore place fee-simple property title or a mortgage note inside a ring-fenced Special Purpose Vehicle, typically a limited liability company or statutory trust.',
            'Investors acquire regulated equity units or debt notes issued by that SPV under an operating agreement and private placement memorandum. Blockchain smart contracts mirror or maintain transfer restrictions on those SPV interests while preserving clear corporate governance, tax reporting (Schedule K-1 or Form 1099), and bankruptcy remoteness.',
            'Before evaluating any tokenization vendor, sponsors should work with experienced securities and real estate counsel to structure the underlying SPV, lender consents, and disclosure documents.'
          ],
          takeaway: 'Real property deeds stay at the county level; compliant RWA structures tokenize regulated interests in the legal entity holding the asset.'
        },
        {
          id: 'rwa-02-compliance',
          code: 'Framework 02',
          tag: 'Identity & Eligibility',
          title: 'KYC, AML, Accreditation & On-Chain Allowlists',
          metrics: [['Reg D 506(c)', 'Verified Accreditation'], ['OFAC / AML', 'Sanctions Screening'], ['Allowlist', 'Smart-Contract Gate']],
          body: [
            'Regulated digital securities cannot be freely transferred to anonymous wallets. Every primary subscriber and secondary transferee must pass Know Your Customer identity checks, Anti-Money Laundering and OFAC sanctions screening, and investor-eligibility verification appropriate to the offering exemption.',
            'Permissioned token standards — such as ERC-3643 or restricted security-token frameworks — embed an identity registry directly into the transfer function so a wallet cannot receive tokens unless a regulated compliance provider or transfer agent has whitelisted that investor’s jurisdiction, lockup expiration, and accreditation status.',
            'This compliance layer protects issuers from inadvertent cap-table violations, forced registration triggers, or prohibited cross-border transfers.'
          ],
          takeaway: 'Smart-contract allowlists enforce securities transfer rules automatically — ensuring tokens only move between KYC-verified, eligible wallets.'
        },
        {
          id: 'rwa-03-participants',
          code: 'Framework 03',
          tag: 'Ecosystem Roles',
          title: 'How Sponsors, Attorneys, Broker-Dealers & Transfer Agents Coordinate',
          metrics: [['Securities Counsel', 'Exemptions & PPM'], ['Broker-Dealer', 'Regulated Placement'], ['Transfer Agent', 'Official Holder Record']],
          body: [
            'No single software platform replaces licensed financial and legal fiduciaries. A compliant real-world asset project brings together five distinct roles: the asset sponsor who originates and operates the real estate; securities counsel who drafts the offering documents and exemption filings; a technology provider who deploys smart-contract infrastructure; an SEC-registered transfer agent who maintains the authoritative investor ledger and handles lost-wallet recovery; and, whenever capital is solicited or secondary trading is facilitated, an appropriately registered broker-dealer or alternative trading system (ATS).',
            'Pegasus operates strictly as a member-directed professional directory where sponsors and regulated service providers discover one another — Pegasus never issues tokens, custody assets, or acts as a broker-dealer.'
          ],
          takeaway: 'Treat tokenization software as plumbing, and engage licensed securities counsel, transfer agents, and broker-dealers for regulated capital activity.'
        },
        {
          id: 'rwa-04-glossary',
          code: 'Framework 04',
          tag: 'Working Glossary',
          title: 'Essential RWA & Digital-Securities Terminology',
          metrics: [['Reg D / Reg S', 'US & Non-US Exemptions'], ['ATS', 'Regulated Secondary Venue'], ['ERC-3643', 'Permissioned Token Spec']],
          body: [
            'Regulation D (Rule 506b and 506c): U.S. SEC private-placement exemptions permitting capital raises from accredited investors without full public IPO registration, subject to strict resale lockups and verification rules. Regulation S: safe harbor governing compliant offers and sales executed outside the United States to non-U.S. persons.',
            'Transfer Agent: an SEC- or banking-regulator-registered entity responsible for maintaining official ownership records, processing distributions, and re-issuing credentials if an investor loses access to a cryptographic key.',
            'Alternative Trading System (ATS): an SEC-regulated, FINRA-member trading venue authorized to match secondary buy and sell orders in private securities — distinct from unregulated decentralized crypto exchanges.'
          ],
          takeaway: 'Fluency in securities exemptions, transfer agency, and ATS rules lets real estate sponsors separate institutional infrastructure from unregulated hype.'
        }
      ]
    }
  };

  var activeModuleIndex = { 'capital-academy': 0, 'education': 0, 'rwa-education': 0 };

  function buildLessonCardHTML(deckKey, idx) {
    var deck = CURRICULA[deckKey];
    if (!deck) return '';
    var m = deck.modules[idx] || deck.modules[0];
    var fullText = m.body.join(' ') + ' Key takeaway: ' + m.takeaway;
    registerSource(m.id, { title: m.code + ': ' + m.title, text: fullText });

    var prevIdx = idx > 0 ? idx - 1 : -1;
    var nextIdx = idx < deck.modules.length - 1 ? idx + 1 : -1;

    return (
      toolbarHTML({ id: m.id, text: fullText }) +
      '<article class="peg-lesson-article">' +
        '<div class="peg-lesson-top">' +
          '<span class="peg-lesson-code">' + esc(m.code) + '</span>' +
          '<span class="peg-lesson-tag">' + esc(m.tag) + '</span>' +
          '<span class="peg-lesson-read">' + esc(estimateMinutes(fullText)) + ' briefing</span>' +
        '</div>' +
        '<h3 class="peg-lesson-h3">' + esc(m.title) + '</h3>' +
        '<div class="peg-lesson-metrics">' +
          m.metrics.map(function (mt) {
            return '<div class="peg-lesson-metric"><div class="v">' + esc(mt[0]) + '</div><div class="l">' + esc(mt[1]) + '</div></div>';
          }).join('') +
        '</div>' +
        '<div class="peg-readable peg-lesson-prose">' +
          m.body.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') +
        '</div>' +
        '<div class="peg-readable peg-lesson-takeaway">' +
          '<div class="k">Practitioner Takeaway</div>' +
          '<div class="v">' + esc(m.takeaway) + '</div>' +
        '</div>' +
        '<div class="peg-lesson-nav">' +
          (prevIdx >= 0
            ? '<button type="button" class="btn btn-ghost btn-sm" data-peg-act="academy-select" data-deck="' + esc(deckKey) + '" data-idx="' + prevIdx + '">← ' + esc(deck.modules[prevIdx].code) + '</button>'
            : '<span></span>') +
          '<span class="peg-lesson-pos">' + (idx + 1) + ' of ' + deck.modules.length + '</span>' +
          (nextIdx >= 0
            ? '<button type="button" class="btn btn-pri btn-sm" data-peg-act="academy-select" data-deck="' + esc(deckKey) + '" data-idx="' + nextIdx + '">' + esc(deck.modules[nextIdx].code) + ': Next Briefing →</button>'
            : '<a class="btn btn-pri btn-sm" href="/signup.html">Join Network →</a>') +
        '</div>' +
        '<div class="peg-lesson-disc">Educational briefing only — not financial, legal, tax, or investment advice, and not an offer or solicitation of securities or loans. Pegasus is a membership marketplace platform; consult licensed professionals before acting on any structure.</div>' +
      '</article>'
    );
  }

  function pillarIconSVG(kind) {
    if (kind === 'calc') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="11" x2="10" y2="11"/><line x1="14" y1="11" x2="16" y2="11"/><line x1="8" y1="15" x2="10" y2="15"/><line x1="14" y1="15" x2="16" y2="15"/><line x1="8" y1="19" x2="16" y2="19"/></svg>';
    }
    if (kind === 'lenders') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V8l7-4 7 4v13"/><path d="M9 21v-6h6v6"/><path d="M9 10h.01"/><path d="M15 10h.01"/></svg>';
    }
    if (kind === 'infra') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';
    }
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>';
  }

  var PAGE_META = {
    'capital-academy': {
      eyebrow: 'Pegasus Capital Academy · Practitioner Briefings',
      h1: 'Learn How Capital Works Before You Deploy It',
      lead: 'Structured practitioner briefings on DSCR credit, transitional bridge leverage, ground-up construction stacks, SBA acquisitions, powered-land infrastructure, and compliant RWA architecture — with built-in audio briefings and reader controls.',
      badges: ['6 Structured Modules', 'Audio Briefings Included', 'DSCR · Bridge · SBA · Infra · RWA'],
      primaryCta: ['Start Module 01 ↓', '#academy-reader'],
      secondaryCta: ['Run Loan Calculators →', '/calculators.html'],
      pillarsEyebrow: 'Applied Capital Tracks',
      pillarsHeading: 'Connect Briefings to Live Platform Tools',
      pillars: [
        { num: '01', icon: 'calc', title: 'Real Estate Credit & Leverage', desc: 'Stress-test DSCR coverage, Fix & Flip ARV margins, Bridge carry, and Construction draws with live math — no login required.', linkLabel: 'Open Loan Calculators →', href: '/calculators.html' },
        { num: '02', icon: 'lenders', title: 'Published Lender Appetite', desc: 'Compare 308+ active lending programs, LTV ceilings, loan sizes, and geographic mandates published directly by lenders.', linkLabel: 'Browse Lending Programs →', href: '/lending-programs.html' },
        { num: '03', icon: 'infra', title: 'Powered Land & AI Infrastructure', desc: 'Inspect verified megawatt utility capacity, high-voltage equipment lots, and hyperscale site mandates across North America.', linkLabel: 'Open Infrastructure Monitor →', href: '/infrastructure.html' },
        { num: '04', icon: 'shield', title: 'RWA & Legal Frameworks', desc: 'Review SPV entity wrappers, Reg D & Reg S exemptions, KYC/AML allowlists, and SEC-registered transfer-agent workflows.', linkLabel: 'Explore RWA Frameworks →', href: '/rwa-education.html' }
      ],
      ctaEyebrow: 'From Framework to Execution',
      ctaH2: 'Put the numbers to work on a real scenario',
      ctaLead: 'Create your free Pegasus profile to connect directly with verified lenders, sponsors, and capital partners — or match a real deal scenario in 60 seconds.',
      ctaPrimary: ['Create Free Profile →', '/signup.html'],
      ctaSecondary: ['Match a Deal Scenario', '/scenario-intake.html']
    },
    'education': {
      eyebrow: 'Pegasus Education Hub · Practitioner Playbooks',
      h1: 'Practical Financing Playbooks for Active Operators',
      lead: 'Field-tested guides on rental portfolio structuring, rehab draw discipline, private credit vs. bank execution, and commercial Debt Yield underwriting.',
      badges: ['4 In-Depth Playbooks', 'Audio Briefings Included', 'Built for Sponsors & Brokers'],
      primaryCta: ['Read Playbook 01 ↓', '#academy-reader'],
      secondaryCta: ['Run Loan Calculators →', '/calculators.html'],
      pillarsEyebrow: 'Execution Toolkit',
      pillarsHeading: 'Model & Match Your Next Transaction',
      pillars: [
        { num: '01', icon: 'calc', title: 'DSCR & Rehab Calculators', desc: 'Run instant debt-service, LTC/ARV, and SBA acquisition payment models before submitting a file.', linkLabel: 'Launch Calculators →', href: '/calculators.html' },
        { num: '02', icon: 'lenders', title: 'Find a Lender by State & Type', desc: 'Filter private lenders, debt funds, and banks by asset class, leverage tier, and U.S. state.', linkLabel: 'Find a Lender →', href: '/find-a-lender.html' },
        { num: '03', icon: 'infra', title: 'Capital Academy Curriculum', desc: 'Complete all six foundational modules covering capital stacks, SBA M&A, and powered-land finance.', linkLabel: 'Open Capital Academy →', href: '/capital-academy.html' },
        { num: '04', icon: 'shield', title: 'Network Feed Briefings', desc: 'Follow daily regulatory updates, HMDA rankings, rate moves, and live deal commentary.', linkLabel: 'Read Network Feed →', href: '/feed.html' }
      ],
      ctaEyebrow: 'Member-Directed Network',
      ctaH2: 'Ready to bring a live deal to the right desk?',
      ctaLead: 'Join 2,900+ companies across private credit, real estate development, construction, energy, and M&A.',
      ctaPrimary: ['Create Free Profile →', '/signup.html'],
      ctaSecondary: ['Explore Lending Programs', '/lending-programs.html']
    },
    'rwa-education': {
      eyebrow: 'Pegasus RWA Network · Compliance & Architecture',
      h1: 'Real-World Asset & Tokenization Frameworks',
      lead: 'Institutional frameworks, legal entity structures, and working terminology covering tokenized real estate, permissioned smart-contract allowlists, and regulated participants.',
      badges: ['4 Compliance Briefings', 'Audio Briefings Included', 'Non-Solicitation · Education Only'],
      primaryCta: ['Start Framework 01 ↓', '#academy-reader'],
      secondaryCta: ['RWA Partner Directory →', '/rwa-network.html'],
      pillarsEyebrow: 'Regulated Ecosystem',
      pillarsHeading: 'Navigate the RWA & Private-Capital Stack',
      pillars: [
        { num: '01', icon: 'shield', title: 'RWA Partner Network', desc: 'Connect with securities attorneys, transfer agents, compliance providers, and tokenization infrastructure teams.', linkLabel: 'Explore RWA Network →', href: '/rwa-network.html' },
        { num: '02', icon: 'calc', title: 'RWA Readiness Check', desc: 'Evaluate entity structure, asset cash flow, legal budget, and compliance prerequisites before engaging vendors.', linkLabel: 'Run Readiness Check →', href: '/rwa-readiness-check.html' },
        { num: '03', icon: 'lenders', title: 'Private Capital Partnerships', desc: 'Explore traditional equity, joint-venture, and private-credit structures alongside digital-securities research.', linkLabel: 'View Private Network →', href: '/private-network.html' },
        { num: '04', icon: 'infra', title: 'Capital Academy Modules', desc: 'Review foundational modules on DSCR credit, construction capital stacks, SBA finance, and powered land.', linkLabel: 'Open Capital Academy →', href: '/capital-academy.html' }
      ],
      ctaEyebrow: 'Compliance-First Networking',
      ctaH2: 'Meet the licensed professionals behind RWA structures',
      ctaLead: 'Build a verified institutional profile on Pegasus and connect directly with sponsors, counsel, and regulated infrastructure partners.',
      ctaPrimary: ['Create Free Profile →', '/signup.html'],
      ctaSecondary: ['Browse RWA Network', '/rwa-network.html']
    }
  };

  function renderAcademyDeck(deckKey, embedded) {
    var deck = CURRICULA[deckKey];
    if (!deck) return '';
    var idx = activeModuleIndex[deckKey] || 0;
    return (
      '<section class="' + (embedded ? 'peg-ac-studio' : 'section peg-academy-sec') + '" id="academy-reader" data-peg-deck="' + esc(deckKey) + '">' +
        '<div class="peg-ac-sec-head">' +
          '<div>' +
            '<div class="peg-ac-kicker">' + esc(deck.eyebrow) + '</div>' +
            '<h2 class="peg-ac-h2">' + esc(deck.heading) + '</h2>' +
            '<p class="peg-academy-sub">' + esc(deck.sub) + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="peg-academy-grid">' +
          '<nav class="peg-academy-nav" aria-label="Briefing modules">' +
            deck.modules.map(function (m, i) {
              var txt = m.body.join(' ') + ' ' + m.takeaway;
              return (
                '<button type="button" class="peg-academy-item' + (i === idx ? ' on' : '') + '" data-peg-act="academy-select" data-deck="' + esc(deckKey) + '" data-idx="' + i + '">' +
                  '<div class="peg-ai-top"><span class="peg-ai-code">' + esc(m.code) + '</span><span class="peg-ai-dur">' + esc(estimateMinutes(txt)) + '</span></div>' +
                  '<div class="peg-ai-title">' + esc(m.title) + '</div>' +
                  '<div class="peg-ai-tag">' + esc(m.tag) + '</div>' +
                '</button>'
              );
            }).join('') +
          '</nav>' +
          '<div class="peg-academy-stage" id="peg-stage-' + esc(deckKey) + '">' +
            buildLessonCardHTML(deckKey, idx) +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderFlagshipAcademyPage(deckKey) {
    var meta = PAGE_META[deckKey] || PAGE_META['capital-academy'];
    return (
      '<div class="peg-ac-wrap">' +
        '<section class="peg-ac-hero">' +
          '<div class="peg-ac-hero-grid">' +
            '<div class="peg-ac-hero-copy">' +
              '<div class="peg-ac-eyebrow"><span class="peg-ac-dot" aria-hidden="true"></span>' + esc(meta.eyebrow) + '</div>' +
              '<h1 class="peg-ac-h1">' + esc(meta.h1) + '</h1>' +
              '<p class="peg-ac-lead">' + esc(meta.lead) + '</p>' +
              '<div class="peg-ac-chips">' +
                meta.badges.map(function (b) { return '<span class="peg-ac-chip">' + esc(b) + '</span>'; }).join('') +
              '</div>' +
            '</div>' +
            '<div class="peg-ac-hero-acts">' +
              '<a class="peg-ac-btn-gold" href="' + esc(meta.primaryCta[1]) + '">' + esc(meta.primaryCta[0]) + '</a>' +
              '<a class="peg-ac-btn-glass" href="' + esc(meta.secondaryCta[1]) + '">' + esc(meta.secondaryCta[0]) + '</a>' +
            '</div>' +
          '</div>' +
        '</section>' +
        renderAcademyDeck(deckKey, true) +
        '<section class="peg-ac-pillars-sec">' +
          '<div class="peg-ac-sec-head">' +
            '<div>' +
              '<div class="peg-ac-kicker">' + esc(meta.pillarsEyebrow) + '</div>' +
              '<h2 class="peg-ac-h2">' + esc(meta.pillarsHeading) + '</h2>' +
            '</div>' +
          '</div>' +
          '<div class="peg-ac-pillars">' +
            meta.pillars.map(function (p) {
              return (
                '<a class="peg-ac-pcard" href="' + esc(p.href) + '">' +
                  '<div class="peg-ac-ptop">' +
                    '<span class="peg-ac-pico">' + pillarIconSVG(p.icon) + '</span>' +
                    '<span class="peg-ac-pnum">TRACK ' + esc(p.num) + '</span>' +
                  '</div>' +
                  '<h3 class="peg-ac-ptitle">' + esc(p.title) + '</h3>' +
                  '<p class="peg-ac-pdesc">' + esc(p.desc) + '</p>' +
                  '<span class="peg-ac-plink">' + esc(p.linkLabel) + '</span>' +
                '</a>'
              );
            }).join('') +
          '</div>' +
        '</section>' +
        '<section class="peg-ac-cta">' +
          '<div class="peg-ac-cta-copy">' +
            '<div class="peg-ac-eyebrow"><span class="peg-ac-dot" aria-hidden="true"></span>' + esc(meta.ctaEyebrow) + '</div>' +
            '<h2 class="peg-ac-cta-h2">' + esc(meta.ctaH2) + '</h2>' +
            '<p class="peg-ac-cta-p">' + esc(meta.ctaLead) + '</p>' +
          '</div>' +
          '<div class="peg-ac-hero-acts">' +
            '<a class="peg-ac-btn-gold" href="' + esc(meta.ctaPrimary[1]) + '">' + esc(meta.ctaPrimary[0]) + '</a>' +
            '<a class="peg-ac-btn-glass" href="' + esc(meta.ctaSecondary[1]) + '">' + esc(meta.ctaSecondary[0]) + '</a>' +
          '</div>' +
        '</section>' +
        '<div class="peg-ac-compliance">' +
          '<strong>Educational &amp; Marketplace Notice:</strong> Pegasus Capital Network is a membership marketplace platform operated by Pegasus Lenders Group LLC. Pegasus is not a lender, mortgage loan originator (MLO), broker-dealer, investment adviser, securities exchange, ATS, real estate broker, transfer agent, or custodian. All briefings are strictly educational and do not constitute financial, legal, tax, or investment advice, nor an offer to sell or solicitation to buy any security or loan. Review our <a href="/disclosures.html">Disclosures</a>.' +
        '</div>' +
      '</div>'
    );
  }

  function selectAcademyModule(deckKey, idx) {
    var deck = CURRICULA[deckKey];
    if (!deck || idx < 0 || idx >= deck.modules.length) return;
    stopActive();
    activeModuleIndex[deckKey] = idx;
    var stage = document.getElementById('peg-stage-' + deckKey);
    if (stage) {
      stage.innerHTML = buildLessonCardHTML(deckKey, idx);
    }
    var sec = document.querySelector('[data-peg-deck="' + deckKey + '"]');
    if (sec) {
      sec.querySelectorAll('.peg-academy-item').forEach(function (b, i) {
        b.classList.toggle('on', i === idx);
      });
    }
  }

  bindEvents();

  window.PegReader = {
    enableReaderPage: enableReaderPage,
    toolbarHTML: toolbarHTML,
    listenPillHTML: listenPillHTML,
    prefsClusterHTML: prefsClusterHTML,
    registerSource: registerSource,
    play: play,
    stop: stopActive,
    togglePause: togglePause,
    cycleSpeed: cycleSpeed,
    applyScale: applyScale,
    applyNight: applyNight,
    getScale: getScale,
    isNight: isNight,
    normalizeSpeech: normalizeSpeech,
    estimateMinutes: estimateMinutes,
    renderAcademyDeck: renderAcademyDeck,
    renderFlagshipAcademyPage: renderFlagshipAcademyPage,
    CURRICULA: CURRICULA
  };
})();
