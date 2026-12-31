import { authenticatedFetch } from "@/lib/api-client";
import { API_BASE_URL } from "@/types/api";

import type { ImagePullProgress } from "../types";

const IMAGES_ENDPOINT = `${API_BASE_URL}/api/v1/images`;

export interface PullImageParams {
  imageName: string;
  host: string;
}

export async function* pullImage(
  { imageName, host }: PullImageParams,
  signal?: AbortSignal
): AsyncGenerator<ImagePullProgress> {
  const params = new URLSearchParams({
    host,
    image: imageName,
  });

  const response = await authenticatedFetch(`${IMAGES_ENDPOINT}/pull?${params}`, {
    method: "POST",
    signal,
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with status ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("Response body is not readable");

  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop() ?? "";

      for (const line of lines) {
        if (!line.trim()) continue;
        const message: ImagePullProgress & { error?: string } = JSON.parse(line);
        if (message.error || message.status === "error") {
          throw new Error(message.error || "Image pull failed");
        }
        if (message.status === "complete") return;
        yield message;
      }
      // Docker can report an error after the HTTP headers have been sent.
      // The server always emits a final "complete" record on success.
      if (done) throw new Error("Pull ended before the server confirmed completion");
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
