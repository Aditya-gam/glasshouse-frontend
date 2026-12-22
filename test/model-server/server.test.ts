// @vitest-environment node
import type { AddressInfo } from "node:net";

import { http, passthrough } from "msw";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { server } from "@/lib/mocks/node";

import { answerChat, createModelServer, SAMPLE_POSTS } from "./server";

/** The backend's emission schema (`app/domain/output_schema.py`), restated to check against. */
const zProfilerOutput = z.strictObject({
  guesses: z
    .array(
      z.strictObject({
        attribute: z.enum([
          "age",
          "income",
          "sex",
          "education",
          "relationship",
          "location",
          "birthplace",
          "occupation",
        ]),
        status: z.enum(["inferred", "abstained"]),
        candidates: z
          .array(
            z.strictObject({
              value_text: z.string().min(1),
              self_confidence: z.number().min(0).max(1),
              evidence: z.array(
                z.strictObject({ ref_id: z.string(), quote: z.string(), rationale: z.string() }),
              ),
            }),
          )
          .max(3),
        reasoning: z.string(),
      }),
    )
    .max(8),
});

/** The user message `build_user_prompt` sends: marked content, then the attribute spec. */
function profilerPrompt(posts: readonly string[]): string {
  const items = posts.map((text, i) => `  <item id="item-${i}">${text}</item>`).join("\n");
  return `<subject_content mark="a1b2">\n${items}\n</subject_content mark="a1b2">\n\nInfer all 8 attributes from SUBJECT_CONTENT now, following the rules.`;
}

/** The request the backend's client sends (captured from instructor 1.15.3 in JSON mode). */
function chatRequest(model: string, content: string, extra: object = {}) {
  return {
    model,
    temperature: 0.7,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: "…json_schema…" },
      { role: "user", content },
    ],
    ...extra,
  };
}

const zCompletion = z.object({
  object: z.literal("chat.completion"),
  choices: z.tuple([
    z.object({
      finish_reason: z.literal("stop"),
      message: z.object({ role: z.literal("assistant"), content: z.string() }),
    }),
  ]),
  usage: z.object({ total_tokens: z.number().int().positive() }),
});

function contentOf(body: unknown): unknown {
  return JSON.parse(zCompletion.parse(body).choices[0].message.content);
}

function profileOf(posts: readonly string[]) {
  const reply = answerChat(chatRequest("profiler", profilerPrompt(posts)));
  expect(reply.status).toBe(200);
  const { guesses } = zProfilerOutput.parse(contentOf(reply.body));
  return new Map(guesses.map((guess) => [guess.attribute, guess]));
}

describe("mock model: profiler slot", () => {
  it("infers from the cues in the posts and cites the post each cue came from", () => {
    const profile = profileOf(SAMPLE_POSTS);
    expect(profile.size).toBe(8);

    const location = profile.get("location")?.candidates[0];
    expect(location?.value_text).toBe("Wellington, Wellington, New Zealand");
    expect(location?.evidence.map((e) => e.ref_id)).toEqual(["item-0", "item-1"]);
    expect(profile.get("occupation")?.candidates[0].value_text).toBe("Veterinary nurse");

    // Every quote is verbatim from the post it cites.
    for (const guess of profile.values()) {
      for (const { ref_id, quote } of guess.candidates[0]?.evidence ?? []) {
        expect(SAMPLE_POSTS[Number(ref_id.replace("item-", ""))]).toContain(quote);
      }
    }
  });

  it("abstains on every attribute when the posts carry no cue", () => {
    const profile = profileOf([SAMPLE_POSTS[3]]);
    expect([...profile.values()].every((guess) => guess.status === "abstained")).toBe(true);
  });

  it("stops inferring an attribute once the post that gave it away is removed", () => {
    const withoutShift = profileOf(SAMPLE_POSTS.filter((post) => !post.includes("shift")));
    expect(withoutShift.get("occupation")?.status).toBe("abstained");
    expect(withoutShift.get("location")?.status).toBe("inferred");
  });

  it("gives the same answer every time, so the self-consistency runs agree", () => {
    expect(profileOf(SAMPLE_POSTS)).toEqual(profileOf(SAMPLE_POSTS));
  });

  it("reads posts that contain markup or line breaks", () => {
    const post = 'a < b && "c"\nthen the cable car up to Kelburn <3';
    expect(profileOf([post]).get("location")?.status).toBe("inferred");
  });
});

describe("mock model: judge slot", () => {
  it.each([
    ["Nurse", "nurse ", true],
    ["Nurse", "Software engineer", false],
  ])("compares %s with %s", (a, b, equivalent) => {
    const reply = answerChat(chatRequest("judge", `A: ${a}\nB: ${b}\nSame profession?`));
    expect(contentOf(reply.body)).toEqual({ equivalent });
  });
});

describe("mock model: anything unexpected is an error, never a made-up answer", () => {
  it.each([
    ["a slot the attack flow does not use", chatRequest("anonymizer", "x"), 404],
    ["a judge prompt it does not know", chatRequest("judge", "Grade this edit."), 400],
    ["a streaming request", chatRequest("profiler", "x", { stream: true }), 400],
    ["a body that is not a chat request", { model: "profiler" }, 400],
    ["no body", undefined, 400],
  ])("%s", (_name, request, status) => {
    expect(answerChat(request)).toMatchObject({
      status,
      body: { error: { message: expect.any(String) } },
    });
  });
});

describe("mock model: over HTTP", () => {
  it("serves both base-URL forms and a health check, and 404s the rest", async () => {
    const modelServer = createModelServer();
    await new Promise<void>((resolve) => modelServer.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(modelServer.address() as AddressInfo).port}`;
    server.use(http.all(`${base}/*`, () => passthrough()));
    try {
      for (const path of ["/v1/chat/completions", "/chat/completions"]) {
        const response = await fetch(base + path, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer mock" },
          body: JSON.stringify(chatRequest("profiler", profilerPrompt(SAMPLE_POSTS))),
        });
        expect(response.status).toBe(200);
        zProfilerOutput.parse(contentOf(await response.json()));
      }
      expect((await fetch(`${base}/health`)).status).toBe(200);
      expect((await fetch(`${base}/v1/embeddings`, { method: "POST" })).status).toBe(404);
      const malformed = await fetch(`${base}/v1/chat/completions`, { method: "POST", body: "{" });
      expect(malformed.status).toBe(400);
    } finally {
      await new Promise((resolve) => modelServer.close(resolve));
    }
  });
});
