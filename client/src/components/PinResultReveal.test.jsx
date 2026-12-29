import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PinResultReveal from "./PinResultReveal";

const state = vi.hoisted(() => ({
  get: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => ({ get: state.get }),
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: state.success,
    error: state.error,
  },
}));

let originalClipboard;
let clipboard;

beforeEach(() => {
  vi.useFakeTimers();
  state.get.mockResolvedValue({ pin: "TEST-PIN-VALUE", serial: "TEST-SERIAL" });
  clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: clipboard,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (originalClipboard) {
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  } else {
    delete navigator.clipboard;
  }
});

describe("PinResultReveal", () => {
  it("reveals, copies, and hides PIN details after 60 seconds", async () => {
    render(<PinResultReveal requestId="request-pin" />);

    expect(
      screen.getByText("Warning: each PIN works five times on one candidate."),
    ).toBeTruthy();
    expect(screen.queryByText("TEST-PIN-VALUE")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Reveal PIN" }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(state.get).toHaveBeenCalledWith("/requests/request-pin/pin");
    expect(screen.getByText("TEST-PIN-VALUE")).toBeTruthy();
    expect(screen.getByText("TEST-SERIAL")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy PIN details" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clipboard.writeText).toHaveBeenCalledWith(
      "Serial: TEST-SERIAL\nPIN: TEST-PIN-VALUE",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.queryByText("TEST-PIN-VALUE")).toBeNull();
    expect(screen.getByRole("button", { name: "Reveal PIN" })).toBeTruthy();
  });

  it("reveals and copies a NECO PIN without a serial", async () => {
    state.get.mockResolvedValue({ pin: "NECO-PIN-ONLY" });
    render(<PinResultReveal requestId="request-neco" />);

    fireEvent.click(screen.getByRole("button", { name: "Reveal PIN" }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText("NECO-PIN-ONLY")).toBeTruthy();
    expect(screen.queryByText("Serial:")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Copy PIN details" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clipboard.writeText).toHaveBeenCalledWith("PIN: NECO-PIN-ONLY");
  });

  it("uses an already delivered PIN immediately without another API call", async () => {
    render(
      <PinResultReveal
        requestId="request-ready"
        pin="READY-PIN-VALUE"
        serial="READY-SERIAL"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reveal PIN" }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(state.get).not.toHaveBeenCalled();
    expect(screen.getByText("READY-PIN-VALUE")).toBeTruthy();
    expect(screen.getByText("READY-SERIAL")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy PIN details" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clipboard.writeText).toHaveBeenCalledWith(
      "Serial: READY-SERIAL\nPIN: READY-PIN-VALUE",
    );
  });
});
