import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ReasonModal from "@/components/ReasonModal";

afterEach(() => {
  cleanup();
});

const renderReasonModal = (props = {}) => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();

  render(
    <ReasonModal
      open
      title="Reject item"
      message="Tell the user why."
      reasonLabel="Rejection reason"
      minLength={10}
      confirmLabel="Reject"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />,
  );

  return { onConfirm, onCancel };
};

describe("ReasonModal", () => {
  it("requires a reason before submitting", () => {
    const { onConfirm } = renderReasonModal();

    fireEvent.click(screen.getByRole("button", { name: "Reject" }));

    expect(screen.getByRole("alert").textContent).toMatch(/required/i);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("treats whitespace-only input as missing", () => {
    const { onConfirm } = renderReasonModal();

    const textarea = screen.getByLabelText(/Rejection reason/i);
    fireEvent.change(textarea, { target: { value: "          " } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));

    expect(screen.getByRole("alert").textContent).toMatch(/required/i);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("enforces the minimum reason length and submits a valid reason", () => {
    const { onConfirm } = renderReasonModal();

    const textarea = screen.getByLabelText(/Rejection reason/i);
    fireEvent.change(textarea, { target: { value: "too short" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));

    expect(screen.getByRole("alert").textContent).toMatch(/at least 10 characters/i);
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.change(textarea, { target: { value: "  Uploaded photos are unclear  " } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith("Uploaded photos are unclear");
  });

  it("cancels without submitting", () => {
    const { onConfirm, onCancel } = renderReasonModal();

    fireEvent.change(screen.getByLabelText(/Rejection reason/i), {
      target: { value: "This should not be submitted" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("closes on Escape unless a request is in flight", () => {
    const { onConfirm, onCancel } = renderReasonModal();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    cleanup();
    const second = renderReasonModal({ loading: true });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(second.onCancel).not.toHaveBeenCalled();
    expect(second.onConfirm).not.toHaveBeenCalled();
  });
});
