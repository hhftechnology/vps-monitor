import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Login from "./Login";

const mockLogin = vi.fn();
const mockNavigate = vi.fn();

vi.mock("@/contexts/auth-context", () => ({
  useAuth: () => ({
    login: mockLogin,
  }),
}));

vi.mock("@/contexts/theme-context", () => ({
  useTheme: () => ({
    theme: "light",
    toggleTheme: vi.fn(),
  }),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe("Login page", () => {
  beforeEach(() => {
    mockLogin.mockReset();
    mockNavigate.mockReset();
    mockLogin.mockResolvedValue(undefined);
  });

  it("names the theme and password controls and updates the password action", () => {
    render(<Login />);
    expect(screen.getByRole("button", { name: "Use dark theme" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeEnabled();
  });

  it("shows proxy fields only in proxy mode and disables submit until complete", async () => {
    render(<Login />);

    expect(screen.queryByLabelText("Proxy username")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Proxy" }));
    expect(screen.getByText(/Reconnect with your proxy credentials/)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByLabelText("Proxy username")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Server URL"), {
      target: { value: "proxy.example.com" },
    });
    fireEvent.change(screen.getByLabelText("Proxy username"), {
      target: { value: "alice" },
    });
    fireEvent.change(screen.getByLabelText("Proxy password"), {
      target: { value: "secret" },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "admin" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password" },
    });

    expect(screen.getByRole("button", { name: "Connect" })).toBeEnabled();
  });

  it("shows Pangolin fields and keeps connect disabled until token is valid", async () => {
    render(<Login />);

    fireEvent.click(screen.getByRole("button", { name: "Pangolin" }));
    expect(screen.getByText(/Reconnect with your Pangolin token/)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByLabelText("Pangolin access token")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Pangolin URL"), {
      target: { value: "pangolin.example.com" },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "admin" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password" },
    });

    expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByLabelText("Token query parameter")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Pangolin access token"), {
      target: { value: "pp6evkhe.3kyqq4a7eay6rp6ow6dacallhm" },
    });

    expect(screen.getByRole("button", { name: "Connect" })).toBeEnabled();
  });

  it("submits URL-only mode without backend credentials", async () => {
    render(<Login />);

    fireEvent.click(screen.getByRole("button", { name: "URL Only" }));
    fireEvent.change(screen.getByLabelText("Server URL"), {
      target: { value: "proxy.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Proxy" }));
    fireEvent.change(screen.getByLabelText("Proxy username"), {
      target: { value: "alice" },
    });
    fireEvent.change(screen.getByLabelText("Proxy password"), {
      target: { value: "secret" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: "proxy-basic",
          baseUrl: "proxy.example.com",
          proxyUsername: "alice",
          proxyPassword: "secret",
        }),
        null,
      );
    });
    expect(mockNavigate).toHaveBeenCalledWith("/");
  });
});
