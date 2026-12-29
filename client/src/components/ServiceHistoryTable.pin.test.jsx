import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ServiceHistoryTable from "./ServiceHistoryTable";

const state = vi.hoisted(() => ({
  get: vi.fn(),
}));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => ({ get: state.get }),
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
  });
});
