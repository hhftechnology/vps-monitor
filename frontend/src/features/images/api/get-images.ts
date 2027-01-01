import type { DockerHost, HostError } from "@/features/containers/types";
import { authenticatedFetch, readJson } from "@/lib/api-client";
import { API_BASE_URL } from "@/types/api";

import type { ImageInfo } from "../types";

const IMAGES_ENDPOINT = `${API_BASE_URL}/api/v1/images`;

export interface GetImagesResponse {
  hosts: string[];
  hostErrors: HostError[];
  images: ImageInfo[];
  readOnly: boolean;
}

export async function getImages(): Promise<GetImagesResponse> {
  const response = await authenticatedFetch(IMAGES_ENDPOINT);

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with status ${response.status}`);
  }

  const data = await readJson<{
    images: ImageInfo[];
    hosts?: DockerHost[];
    readOnly?: boolean;
    hostErrors?: HostError[];
  }>(response);

  if (!Array.isArray(data?.images)) {
    throw new Error("Unexpected response format");
  }

  // Older servers only returned image rows. An explicit host list is authoritative.
  const names = Array.isArray(data.hosts)
    ? data.hosts.map((host) => host.name)
    : data.images.map((image) => image.host);
  return {
    hosts: [...new Set(names.filter(Boolean))],
    hostErrors: Array.isArray(data.hostErrors) ? data.hostErrors : [],
    images: data.images,
    readOnly: data.readOnly ?? false,
  };
}
