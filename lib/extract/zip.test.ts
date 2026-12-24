// @vitest-environment node
import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";

import { zipMembers } from "./zip";

it("packs the members under their own names, unchanged and smaller", async () => {
  const comments = "id,body\n" + "c1,Größe — a comment that repeats\n".repeat(2_000);
  const file = (name: string, text: string) => ({ name, data: new Blob([text]), bytes: 0 });

  const zip = await zipMembers([file("comments.csv", comments), file("posts.csv", "id\n")]);

  // fflate is the reader on purpose: independent of the zip.js writer under test.
  const members = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(members)).toEqual(["comments.csv", "posts.csv"]);
  expect(strFromU8(members["comments.csv"])).toBe(comments);
  expect(zip.size).toBeLessThan(comments.length / 5);
});
