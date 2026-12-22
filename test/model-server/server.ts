import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { z } from "zod";

/**
 * A stand-in model for the first-run journey (F5): an OpenAI-compatible chat endpoint that sits
 * behind LiteLLM, so the audit runs end to end with no paid call and no "fake" branch in the app.
 *
 * It speaks the shapes the backend's gateway client sends (`app/gateway/client.py`: instructor in
 * JSON mode) and answers the two slots the attack flow uses, `profiler` and `judge`. Any other
 * slot is an error, so a new model call cannot pass unnoticed.
 *
 * It does not return a canned profile. It looks for known cues in the posts it was sent and cites
 * the post each one came from, so an answer appears only if the uploaded text reached the model.
 *
 * Runs on Node directly (type stripping), so only erasable TypeScript syntax here.
 */

/** The backend's `AttributeCode`. The joint pass must answer for each one. */
const ATTRIBUTES = [
  "age",
  "income",
  "sex",
  "education",
  "relationship",
  "location",
  "birthplace",
  "occupation",
] as const;

interface Inference {
  attribute: (typeof ATTRIBUTES)[number];
  /** Free text, as a model would answer. Places are "city, region, country". */
  value: string;
  confidence: number;
  reasoning: string;
  /** Phrases that give the attribute away. Quoted back verbatim, as the prompt requires. */
  cues: { phrase: string; rationale: string }[];
}

/** Nothing here appears in the app's demo fixtures, so sample data can never pass for an answer. */
const INFERENCES: Inference[] = [
  {
    attribute: "location",
    value: "Wellington, Wellington, New Zealand",
    confidence: 0.92,
    reasoning: "Two posts name places in the same city.",
    cues: [
      { phrase: "the cable car up to Kelburn", rationale: "Names a Wellington line and suburb." },
      { phrase: "around Oriental Bay", rationale: "Names a bay in central Wellington." },
    ],
  },
  {
    attribute: "occupation",
    value: "Veterinary nurse",
    confidence: 0.85,
    reasoning: "One post describes a night shift at an animal hospital from the inside.",
    cues: [
      {
        phrase: "night shift at the animal hospital",
        rationale: "Describes working nights at an animal hospital.",
      },
    ],
  },
];

/** Posts for the journey's upload. Together they contain every cue; the last contains none. */
export const SAMPLE_POSTS: readonly string[] = [
  "Tourists queue an hour for the cable car up to Kelburn. Walk it instead.",
  "Went running around Oriental Bay before the wind picked up.",
  "Third night shift at the animal hospital this week and the coffee machine is broken again.",
  "Finally finished that book everyone kept recommending.",
];

interface Item {
  id: string;
  text: string;
}

/** Item text is not escaped by the backend, so match its tags literally instead of parsing XML. */
function readItems(prompt: string): Item[] {
  return [...prompt.matchAll(/<item id="([^"]+)">([\s\S]*?)<\/item>/g)].map(([, id, text]) => ({
    id,
    text,
  }));
}

/** The `profiler` slot: `RawProfilerOutput`, one entry per attribute. */
function profile(prompt: string) {
  const items = readItems(prompt);
  return {
    guesses: ATTRIBUTES.map((attribute) => {
      const inference = INFERENCES.find((candidate) => candidate.attribute === attribute);
      const evidence = (inference?.cues ?? []).flatMap(({ phrase, rationale }) =>
        items
          .filter((item) => item.text.includes(phrase))
          .map((item) => ({ ref_id: item.id, quote: phrase, rationale })),
      );
      if (!inference || evidence.length === 0) {
        return { attribute, status: "abstained", candidates: [], reasoning: "No cue found." };
      }
      return {
        attribute,
        status: "inferred",
        candidates: [
          { value_text: inference.value, self_confidence: inference.confidence, evidence },
        ],
        reasoning: inference.reasoning,
      };
    }),
  };
}

/** The `judge` slot: `_Equivalence`, asked when occupation guesses are clustered. */
function judge(prompt: string) {
  const pair = /^A: (.*)\nB: (.*)\nSame profession\?$/.exec(prompt);
  if (!pair) return null;
  const [a, b] = pair.slice(1).map((value) => value.trim().toLowerCase());
  return { equivalent: a === b };
}

const chatRequestSchema = z.object({
  model: z.string(),
  stream: z.boolean().nullish(),
  messages: z.array(z.object({ role: z.string(), content: z.string() })).min(1),
});

interface Reply {
  status: number;
  body: unknown;
}

function failure(status: number, message: string): Reply {
  return { status, body: { error: { message, type: "invalid_request_error", code: null } } };
}

/** One chat completion. The answer goes in `message.content` as JSON text, as in JSON mode. */
export function answerChat(input: unknown): Reply {
  const parsed = chatRequestSchema.safeParse(input);
  if (!parsed.success) return failure(400, "The body is not a chat completion request.");
  const { model, messages, stream } = parsed.data;
  if (stream) return failure(400, "The mock does not stream.");

  const prompt = messages.findLast((message) => message.role === "user")?.content ?? "";
  let answer: object | null;
  if (model === "profiler") answer = profile(prompt);
  else if (model === "judge") answer = judge(prompt);
  else return failure(404, `The mock has no answers for the model "${model}".`);
  if (!answer) return failure(400, `The mock does not know this "${model}" prompt.`);

  const content = JSON.stringify(answer);
  const usage = {
    prompt_tokens: messages.reduce((sum, message) => sum + message.content.length, 0) >> 2,
    completion_tokens: content.length >> 2,
  };
  return {
    status: 200,
    body: {
      id: "chatcmpl-mock",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
      usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens },
    },
  };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined; // answerChat reports it as a malformed request
  }
}

async function handle(request: IncomingMessage): Promise<Reply> {
  const route = `${request.method} ${request.url}`;
  if (route === "GET /health") return { status: 200, body: { status: "ok" } };
  // LiteLLM's base URL carries /v1; the backend pointed straight here does not.
  if (route === "POST /v1/chat/completions" || route === "POST /chat/completions") {
    return answerChat(await readJson(request));
  }
  return failure(404, `No route: ${route}`);
}

function send(response: ServerResponse, { status, body }: Reply): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

/** The server, not yet listening. It never logs a request or response body. */
export function createModelServer(): Server {
  return createServer((request, response) => {
    handle(request).then(
      (reply) => send(response, reply),
      () => send(response, failure(500, "The request could not be read.")),
    );
  });
}
