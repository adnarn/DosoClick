import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ServiceHistoryTable from "./ServiceHistoryTable";

const state = vi.hoisted(() => ({
  get: vi.fn(),
  getBlob: vi.fn(),
}));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => ({ get: state.get, getBlob: state.getBlob }),
}));

describe("PIN service history", () => {
  it("shows PIN ready and lets the owner reveal a completed PIN request", async () => {
    state.get.mockImplementation(async (path) => {
      if (path.startsWith("/services/waec-checker-pin/requests?")) {
        return {
          requests: [
            {
              reference: "PIN-REF-1",
              serviceName: "Checker PIN",
              status: "completed",
              maskedInputs: {
                deliveryEmail: "de**********st",
                deliveryPhone: "08*******78",
              },
              message: "PIN ready",
              price: 3500,
              hasResult: true,
              createdAt: "2026-01-05T09:00:00.000Z",
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        };
      }
      if (path === "/requests/PIN-REF-1/pin") {
        return { success: true, pin: "OWNER-PIN-TEST", serial: "OWNER-SERIAL" };
      }
      throw new Error(`Unexpected API path: ${path}`);
    });
    state.getBlob.mockImplementation(async (path) => {
      if (path === "/requests/PIN-REF-1/pin-card") {
        return new Blob(["%PDF-1.4 mock"], { type: "application/pdf" });
      }
      throw new Error(`Unexpected API path: ${path}`);
    });

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:history-pin-card");
    URL.revokeObjectURL = vi.fn();
    try {
      render(<ServiceHistoryTable serviceId="waec-checker-pin" />);

      expect(await screen.findByText("PIN ready")).toBeTruthy();
    expect(
      screen.getByText(
        "Delivery Email: de**********st · Delivery Phone: 08*******78",
      ),
    ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Reveal PIN" }));
      expect(await screen.findByText("OWNER-PIN-TEST")).toBeTruthy();
      expect(screen.getByText("OWNER-SERIAL")).toBeTruthy();

      expect(
        screen.getByRole("button", { name: "View card" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Download PDF" }),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "View card" }));
      expect(
        await screen.findByRole("dialog", { name: "PIN card preview" }),
      ).toBeTruthy();
      await waitFor(() => {
        expect(state.getBlob).toHaveBeenCalledWith(
          "/requests/PIN-REF-1/pin-card",
        );
      });
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it("shows the PIN count and reveals all PINs for a multi-PIN request", async () => {
    state.get.mockImplementation(async (path) => {
      if (path.startsWith("/services/waec-checker-pin/requests?")) {
        return {
          requests: [
            {
              reference: "PIN-REF-MULTI",
              serviceName: "Checker PIN",
              status: "completed",
              maskedInputs: {},
              message: "PIN ready",
              price: 10500,
              quantity: 3,
              hasResult: true,
              createdAt: "2026-01-05T09:00:00.000Z",
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        };
      }
      if (path === "/requests/PIN-REF-MULTI/pin") {
        return {
          success: true,
          pins: [
            { pin: "HISTORY-PIN-1", serial: "HISTORY-SERIAL-1" },
            { pin: "HISTORY-PIN-2", serial: "HISTORY-SERIAL-2" },
            { pin: "HISTORY-PIN-3", serial: "HISTORY-SERIAL-3" },
          ],
        };
      }
      throw new Error(`Unexpected API path: ${path}`);
    });

    render(<ServiceHistoryTable serviceId="waec-checker-pin" />);

    expect(await screen.findByText("PIN ready")).toBeTruthy();
    const row = screen.getByText("PIN ready").closest("tr");
    expect(row.textContent).toContain("3 PINs");
    fireEvent.click(
      screen.getByRole("button", { name: "Reveal PINs" }),
    );
    expect(await screen.findByText("HISTORY-PIN-1")).toBeTruthy();
    expect(screen.getByText("HISTORY-PIN-2")).toBeTruthy();
    expect(screen.getByText("HISTORY-PIN-3")).toBeTruthy();
    expect(screen.getByText("HISTORY-SERIAL-3")).toBeTruthy();
  });
});
