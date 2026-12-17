// Pegasus Capital Network — Institutional Audio Briefing (Neural TTS)
// Endpoint: /.netlify/functions/audio-briefing  (aliased at /api/audio-briefing)
//
// Provider priority (server-side secrets only; never exposed to client):
//   1. ElevenLabs Neural TTS  — ELEVENLABS_API_KEY (+ optional ELEVENLABS_VOICE_ID, ELEVENLABS_MODEL_ID)
//   2. OpenAI Neural TTS      — OPENAI_API_KEY (+ optional OPENAI_TTS_MODEL, OPENAI_TTS_VOICE)
//
// When neither secret is configured in Netlify env, returns HTTP 503
// { ok: false, code: "tts_unconfigured" } with Cache-Control: no-store so the
// browser PegReader client immediately falls back to enhanced natural speech.

const MAX_CHARS = 3800;
const ALLOWED_HOSTS = new Set([
  "pegasuscapitalnetwork.com",
  "www.pegasuscapitalnetwork.com",
  "localhost",
  "127.0.0.1",
]);

function env(name) {
  return (
    globalThis.Netlify?.env?.get(name) ||
    (typeof process !== "undefined" && process.env ? process.env[name] : "") ||
    ""
  ).trim();
}

function isAllowedOrigin(request) {
  const origin = request.headers.get("origin") || request.headers.get("referer") || "";
  if (!origin) return true; // direct <audio src> fetch in some browsers omits Origin
  try {
    const u = new URL(origin);
    if (ALLOWED_HOSTS.has(u.hostname)) return true;
    if (u.hostname.endsWith(".netlify.app")) return true;
    return false;
  } catch {
    return false;
  }
}

function corsHeaders(request) {
  const origin = request.headers.get("origin") || "";
  let allow = "https://pegasuscapitalnetwork.com";
  try {
    if (origin) {
      const u = new URL(origin);
      if (ALLOWED_HOSTS.has(u.hostname) || u.hostname.endsWith(".netlify.app")) {
        allow = origin;
      }
    }
  } catch {
    /* ignore */
  }
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

/**
 * Normalizes financial abbreviations, tickers, currency shorthand, and URLs
 * so TTS engines pronounce institutional CRE / capital-markets copy naturally.
 */
export function normalizeFinancialSpeech(raw) {
  let s = String(raw || "");

  // Remove raw URLs and domain paths
  s = s.replace(/https?:\/\/\S+/gi, "");
  s = s.replace(/\bpegasuscapitalnetwork\.com\/\S*/gi, "Pegasus Capital Network");
  s = s.replace(/\bwww\.[a-z0-9.-]+\.[a-z]{2,}\S*/gi, "");

  // Strip decorative symbols & bullets into clean pauses
  s = s.replace(/[↗→←↔✦◈◎◆⬢▦◉⟡★♥♡💬📷🔗]/g, " ");
  s = s.replace(/^\s*[•·▪▸\-–—]\s+/gm, "");
  s = s.replace(/\s*[·|]\s*/g, ", ");

  // Currency shorthand: $58.2M, $31.1B, $500K, ~$27M
  s = s.replace(/~\s*\$/g, "approximately $");
  s = s.replace(
    /\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*([TBMK])\b/gi,
    (_, num, unit) => {
      const map = { t: "trillion", b: "billion", m: "million", k: "thousand" };
      return `${num.replace(/,/g, "")} ${map[unit.toLowerCase()]} dollars`;
    }
  );
  s = s.replace(/\$\s*(\d+(?:,\d{3})+(?:\.\d+)?)\b/g, "$1 dollars");

  // Basis points & yields
  s = s.replace(/\b(\d+)\s*[–-]\s*(\d+)\s*bps\b/gi, "$1 to $2 basis points");
  s = s.replace(/\b(\d+(?:\.\d+)?)\s*bps\b/gi, "$1 basis points");

  // Tenors & quarters
  s = s.replace(/\b(2|3|5|7|10|15|20|30)Y\b/g, "$1-year");
  s = s.replace(/\b(1|3|6|12)M\s+T-Bill/gi, "$1-month Treasury Bill");
  s = s.replace(/\bQ1\b/g, "first quarter");
  s = s.replace(/\bQ2\b/g, "second quarter");
  s = s.replace(/\bQ3\b/g, "third quarter");
  s = s.replace(/\bQ4\b/g, "fourth quarter");

  // Multipliers like 1.25x
  s = s.replace(/\b(\d+\.\d+)x\b/gi, "$1 times");

  // Domain acronyms pronounced cleanly
  const acronyms = [
    [/\bDSCR\b/g, "D S C R"],
    [/\bSOFR\b/g, "SOFR"],
    [/\bLTV\b/g, "L T V"],
    [/\bLTC\b/g, "L T C"],
    [/\bARV\b/g, "A R V"],
    [/\bDTI\b/g, "D T I"],
    [/\bNOI\b/g, "N O I"],
    [/\bPITIA\b/g, "P I T I A"],
    [/\bBRRRR\b/g, "B R R R R"],
    [/\bHMDA\b/g, "H M D A"],
    [/\bCFPB\b/g, "C F P B"],
    [/\bFHA\b/g, "F H A"],
    [/\bUSDA\b/g, "U S D A"],
    [/\bSBA\b/g, "S B A"],
    [/\bCRE\b/g, "commercial real estate"],
    [/\bRWA\b/g, "real-world asset"],
    [/\bRWAs\b/g, "real-world assets"],
    [/\bKYC\/AML\b/gi, "K Y C and A M L"],
    [/\bKYC\b/g, "K Y C"],
    [/\bAML\b/g, "A M L"],
    [/\bMLO\b/g, "M L O"],
    [/\bMSR\b/g, "M S R"],
    [/\bMSAs\b/g, "M S As"],
    [/\bGSEs\b/g, "G S Es"],
    [/\bSPV\b/g, "S P V"],
    [/\bMW\b/g, "megawatts"],
  ];
  for (const [re, rep] of acronyms) s = s.replace(re, rep);

  s = s.replace(/\s+/g, " ").trim();
  if (s.length > MAX_CHARS) {
    s = s.slice(0, MAX_CHARS).replace(/\s+\S*$/, "") + ".";
  }
  return s;
}

async function synthesizeElevenLabs(text, apiKey) {
  const voiceId = env("ELEVENLABS_VOICE_ID") || "JBFqnCBsd6RMkjVDRZzb"; // George — calm broadcast tone
  const modelId = env("ELEVENLABS_MODEL_ID") || "eleven_turbo_v2_5";
  const res = await globalThis.fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_64`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: {
          stability: 0.58,
          similarity_boost: 0.76,
          style: 0.12,
          use_speaker_boost: true,
        },
      }),
      signal: AbortSignal.timeout(9000),
    }
  );
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`elevenlabs ${res.status}: ${msg.slice(0, 160)}`);
  }
  return await res.arrayBuffer();
}

async function synthesizeOpenAI(text, apiKey) {
  const model = env("OPENAI_TTS_MODEL") || "tts-1-hd";
  const voice = env("OPENAI_TTS_VOICE") || "onyx"; // authoritative financial briefing voice
  const res = await globalThis.fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      voice,
      input: text,
      response_format: "mp3",
      speed: 1.0,
    }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`openai-tts ${res.status}: ${msg.slice(0, 160)}`);
  }
  return await res.arrayBuffer();
}

export default async (request) => {
  const cors = corsHeaders(request);

  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: cors });
  }

  if (!isAllowedOrigin(request)) {
    return new Response(JSON.stringify({ ok: false, code: "forbidden_origin" }), {
      status: 403,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, code: "method_not_allowed" }), {
      status: 405,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const elevenKey = env("ELEVENLABS_API_KEY");
  const openaiKey = env("OPENAI_API_KEY");

  if (!elevenKey && !openaiKey) {
    return new Response(
      JSON.stringify({
        ok: false,
        code: "tts_unconfigured",
        message: "Neural TTS API key not configured; use client speech engine.",
      }),
      {
        status: 503,
        headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
      }
    );
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, code: "invalid_json" }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const rawText = [body.title, body.text].filter(Boolean).join(". ");
  const normalized = normalizeFinancialSpeech(rawText);
  if (!normalized || normalized.length < 12) {
    return new Response(JSON.stringify({ ok: false, code: "text_too_short" }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  try {
    let audioBuffer = null;
    let provider = "";
    if (elevenKey) {
      try {
        audioBuffer = await synthesizeElevenLabs(normalized, elevenKey);
        provider = "elevenlabs";
      } catch (err) {
        console.error("[audio-briefing] ElevenLabs error:", err?.message || err);
        if (!openaiKey) throw err;
      }
    }
    if (!audioBuffer && openaiKey) {
      audioBuffer = await synthesizeOpenAI(normalized, openaiKey);
      provider = "openai";
    }

    return new Response(audioBuffer, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": "audio/mpeg",
        "Cache-Control": "private, max-age=86400",
        "X-Audio-Provider": provider,
      },
    });
  } catch (err) {
    console.error("[audio-briefing] Synthesis failed:", err?.message || err);
    return new Response(
      JSON.stringify({ ok: false, code: "tts_failed" }),
      {
        status: 502,
        headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
      }
    );
  }
};
