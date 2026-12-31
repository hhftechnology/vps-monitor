import { afterEach, describe, expect, it, vi } from "vitest";

import { getImages } from "./get-images";
import { pullImage } from "./pull-image";

afterEach(() => vi.unstubAllGlobals());

function reply(body: string) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
}

async function consume() {
  const messages = [];
  for await (const message of pullImage({ imageName: "gateway", host: "node-a" })) {
    messages.push(message.status);
  }
  return messages;
}

describe("Image inventory and pulls", () => {
  it("retains the configured hosts even before the first pull", async () => {
    reply(JSON.stringify({ images: [], hosts: [{ name: "node-a", host: "unix:///docker.sock" }] }));
    expect((await getImages()).hosts).toEqual(["node-a"]);
  });

  it("accepts the completion record without a final newline", async () => {
    reply('{"status":"pulling"}\n{"status":"complete"}');
    expect(await consume()).toEqual(["pulling"]);
  });

  it("surfaces the Docker error even with an HTTP 200", async () => {
    reply('{"status":"pulling"}\n{"error":"unknown manifest"}\n');
    await expect(consume()).rejects.toThrow("unknown manifest");
  });

  it.each(["", '{"status":"pulling"}\n', "malformed"])(
    "rejects incomplete or broken progress %j", async (body) => {
      reply(body);
      await expect(consume()).rejects.toThrow();
    }
  );
});
