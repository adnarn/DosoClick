import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

import { ThemeProvider } from "@/contexts/theme-context";
import ThemeToggle from "@/components/ThemeToggle";

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("light", "dark");
  localStorage.clear();
});

describe("ThemeToggle", () => {
  it("defaults to dark mode and switches to light on click", () => {
    render(
      <ThemeProvider
        defaultTheme="dark"
        storageKey="test-theme"
      >
        <ThemeToggle />
      </ThemeProvider>,
    );

    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));

    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("test-theme")).toBe("light");
  });

  it("switches back to dark mode on a second click", () => {
    render(
      <ThemeProvider
        defaultTheme="dark"
        storageKey="test-theme"
      >
        <ThemeToggle />
      </ThemeProvider>,
    );

    const toggle = screen.getByRole("button", { name: "Toggle theme" });
    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("test-theme")).toBe("dark");
  });
});
