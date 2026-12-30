import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PinResultReveal from "./PinResultReveal";

const state = vi.hoisted(() => ({
  get: vi.fn(),
  getBlob: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => ({ get: state.get, getBlob: state.getBlob }),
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
  state.getBlob.mockResolvedValue(
    new Blob(["%PDF-1.4 mock pin card"], { type: "application/pdf" }),
  );
  state.success.mockReset();
  state.error.mockReset();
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

  it("previews and downloads the generated PIN card beside Reveal PIN", async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:pin-card-preview");
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      render(<PinResultReveal requestId="request-card" />);

      expect(screen.getByRole("button", { name: "Reveal PIN" })).toBeTruthy();
      const viewButton = screen.getByRole("button", { name: "View card" });
      const downloadButton = screen.getByRole("button", {
        name: "Download PDF",
      });

      fireEvent.click(viewButton);
      await act(async () => {
        await Promise.resolve();
      });

      expect(state.getBlob).toHaveBeenCalledWith(
        "/requests/request-card/pin-card",
      );
      expect(
        screen.getByRole("dialog", { name: "PIN card preview" }),
      ).toBeTruthy();
      expect(screen.getByTitle("PIN card").getAttribute("src")).toBe(
        "blob:pin-card-preview",
      );

      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(
        "blob:pin-card-preview",
      );

      fireEvent.click(downloadButton);
      await act(async () => {
        await Promise.resolve();
      });
      expect(state.getBlob).toHaveBeenCalledTimes(2);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy.mock.instances[0].download).toBe(
        "pin-card-request-card.pdf",
      );
      expect(state.success).toHaveBeenCalledWith("PIN card downloaded.");
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it("shows a clear message and no card when the card is refused", async () => {
    state.getBlob.mockRejectedValueOnce(
      new Error(
        "This request was refunded, so a PIN card is no longer available.",
      ),
    );
    render(<PinResultReveal requestId="request-refunded" />);

    fireEvent.click(screen.getByRole("button", { name: "View card" }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByRole("alert")).toHaveProperty(
      "textContent",
      "This request was refunded, so a PIN card is no longer available.",
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(state.error).toHaveBeenCalledWith(
      "This request was refunded, so a PIN card is no longer available.",
    );
  });

  it("reveals multiple PINs from the server and copies numbered entries", async () => {
    state.get.mockResolvedValueOnce({
      success: true,
      pins: [
        { pin: "MULTI-PIN-1", serial: "MULTI-SERIAL-1" },
        { pin: "MULTI-PIN-2", serial: "MULTI-SERIAL-2" },
        { pin: "MULTI-PIN-3" },
      ],
    });
    render(<PinResultReveal requestId="request-multi" quantity={3} />);

    expect(screen.getByText(/keep each PIN/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reveal PINs" }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(state.get).toHaveBeenCalledWith("/requests/request-multi/pin");
    expect(screen.getByText("PIN 1")).toBeTruthy();
    expect(screen.getByText("PIN 2")).toBeTruthy();
    expect(screen.getByText("PIN 3")).toBeTruthy();
    expect(screen.getByText("MULTI-PIN-1")).toBeTruthy();
    expect(screen.getByText("MULTI-PIN-2")).toBeTruthy();
    expect(screen.getByText("MULTI-PIN-3")).toBeTruthy();
    expect(screen.getByText("MULTI-SERIAL-1")).toBeTruthy();
    expect(screen.getByText("MULTI-SERIAL-2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy PIN details" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clipboard.writeText).toHaveBeenCalledWith(
      "PIN 1:\nSerial: MULTI-SERIAL-1\nPIN: MULTI-PIN-1\n\nPIN 2:\nSerial: MULTI-SERIAL-2\nPIN: MULTI-PIN-2\n\nPIN 3:\nPIN: MULTI-PIN-3",
    );

    fireEvent.click(screen.getByRole("button", { name: "Hide PINs" }));
    expect(screen.queryByText("MULTI-PIN-1")).toBeNull();
  });

  it("uses already delivered multi-PIN results immediately without another API call", async () => {
    render(
      <PinResultReveal
        requestId="request-multi-inline"
        quantity={2}
        pins={[
          { pin: "INLINE-PIN-1", serial: "INLINE-SERIAL-1" },
          { pin: "INLINE-PIN-2" },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reveal PINs" }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(state.get).not.toHaveBeenCalled();
    expect(screen.getByText("INLINE-PIN-1")).toBeTruthy();
    expect(screen.getByText("INLINE-PIN-2")).toBeTruthy();
    expect(screen.getByText("INLINE-SERIAL-1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy PIN details" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clipboard.writeText).toHaveBeenCalledWith(
      "PIN 1:\nSerial: INLINE-SERIAL-1\nPIN: INLINE-PIN-1\n\nPIN 2:\nPIN: INLINE-PIN-2",
    );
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
