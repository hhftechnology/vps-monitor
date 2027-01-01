import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import About from "./About";

describe("About page", () => {
  it("renders app info and walkthrough replay action", () => {
    render(
      <MemoryRouter>
        <About />
      </MemoryRouter>,
    );

    expect(screen.getByText("About VPS Monitor")).toBeInTheDocument();
    expect(screen.getByText("Version test-version")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /replay walkthrough/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /github repository/i })).toBeInTheDocument();
  });
});
