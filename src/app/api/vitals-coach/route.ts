/**
 * Optionally proxies an explicitly consented, numeric-only wellness prompt to a
 * configured LLM provider; it never receives or forwards video or facial data.
 */
import {
  isVitalsContext,
  type VitalsCoachInput,
  type VitalsCoachResponse,
} from "@/lib/vitalsCoach";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function GET(): Promise<Response> {
  return Response.json(
    { configured: Boolean(process.env.VITALS_COACH_API_KEY) },
    { headers: PRIVATE_HEADERS }
  );
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.VITALS_COACH_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "Contextual AI is not configured; use the local fallback." },
      { status: 503, headers: PRIVATE_HEADERS }
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 2048) {
    return Response.json(
      { error: "Request is larger than the allowed numeric-only payload." },
      { status: 413, headers: PRIVATE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 2048) {
      return Response.json(
        { error: "Request is larger than the allowed numeric-only payload." },
        { status: 413, headers: PRIVATE_HEADERS }
      );
    }
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Response.json(
        { error: "Expected a numeric-only vitals object." },
        { status: 400, headers: PRIVATE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: "Invalid JSON request body." },
      { status: 400, headers: PRIVATE_HEADERS }
    );
  }

  const { bpm, rmssd, confidencePercent, context } = body;
  if (
    typeof bpm !== "number" ||
    !Number.isFinite(bpm) ||
    bpm < 35 ||
    bpm > 220 ||
    typeof rmssd !== "number" ||
    !Number.isFinite(rmssd) ||
    rmssd < 0 ||
    rmssd > 250 ||
    typeof confidencePercent !== "number" ||
    !Number.isFinite(confidencePercent) ||
    confidencePercent < 0 ||
    confidencePercent > 100 ||
    !isVitalsContext(context)
  ) {
    return Response.json(
      { error: "Vitals or context values are invalid." },
      { status: 400, headers: PRIVATE_HEADERS }
    );
  }

  const input: VitalsCoachInput = {
    bpm,
    rmssd,
    confidencePercent,
    context,
  };
  const endpoint =
    process.env.VITALS_COACH_ENDPOINT ??
    "https://api.openai.com/v1/chat/completions";
  const model = process.env.VITALS_COACH_MODEL ?? "gpt-4o-mini";

  let providerResponse: Response;
  try {
    providerResponse = await fetch(endpoint, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are a cautious educational wellness explainer, not a clinician. Never diagnose, infer disease, or claim clinical-grade accuracy. Explain the provided pulse BPM, RMSSD, confidence, and user-selected context in plain English. Give one gentle, actionable 60-second recovery tip. Mention uncertainty, especially when confidence is below 60%. Return only a JSON object with string fields explanation and recoveryTip. Do not request or infer identity.",
          },
          {
            role: "user",
            content: JSON.stringify({
              bpm: input.bpm,
              rmssd: input.rmssd,
              confidencePercent: input.confidencePercent,
              context: input.context,
            }),
          },
        ],
      }),
    });
  } catch {
    return Response.json(
      { error: "The configured contextual AI provider could not be reached." },
      { status: 502, headers: PRIVATE_HEADERS }
    );
  }

  if (!providerResponse.ok) {
    return Response.json(
      { error: `Contextual AI provider returned HTTP ${providerResponse.status}.` },
      { status: 502, headers: PRIVATE_HEADERS }
    );
  }

  let providerBody: {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  try {
    providerBody = await providerResponse.json();
  } catch {
    return Response.json(
      { error: "The configured AI provider returned invalid JSON." },
      { status: 502, headers: PRIVATE_HEADERS }
    );
  }

  const content = providerBody.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    return Response.json(
      { error: "The configured AI provider returned no explanation." },
      { status: 502, headers: PRIVATE_HEADERS }
    );
  }

  let generated: { explanation?: unknown; recoveryTip?: unknown };
  try {
    generated = JSON.parse(content) as typeof generated;
  } catch {
    return Response.json(
      { error: "The configured AI provider returned an invalid response shape." },
      { status: 502, headers: PRIVATE_HEADERS }
    );
  }
  if (
    typeof generated.explanation !== "string" ||
    typeof generated.recoveryTip !== "string"
  ) {
    return Response.json(
      { error: "The configured AI provider omitted required response fields." },
      { status: 502, headers: PRIVATE_HEADERS }
    );
  }

  const response: VitalsCoachResponse = {
    explanation: generated.explanation.slice(0, 1200),
    recoveryTip: generated.recoveryTip.slice(0, 600),
    source: "configured-ai",
  };
  return Response.json(response, { headers: PRIVATE_HEADERS });
}
