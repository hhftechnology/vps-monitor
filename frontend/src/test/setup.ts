import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => {
	cleanup();
});


if (!window.matchMedia) {
  window.matchMedia = (media) => Object.assign(new EventTarget(), {
    media, matches: false, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
  });
}
