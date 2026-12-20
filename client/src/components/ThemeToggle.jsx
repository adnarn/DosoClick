import { Moon, Sun } from "lucide-react";
import PropTypes from "prop-types";

import { useTheme } from "@/hooks/use-theme";
import { cn } from "@/utils/cn";

const ThemeToggle = ({ className }) => {
    const { theme, setTheme } = useTheme();

    const isDark =
        theme === "dark" ||
        (theme === "system" &&
            typeof window !== "undefined" &&
            window.matchMedia?.("(prefers-color-scheme: dark)").matches);

    return (
        <button
            type="button"
            aria-label="Toggle theme"
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            onClick={() => setTheme(isDark ? "light" : "dark")}
            className={cn("icon-btn", className)}
        >
            {isDark ? <Moon size={19} /> : <Sun size={19} />}
        </button>
    );
};

ThemeToggle.propTypes = {
    className: PropTypes.string,
};

export default ThemeToggle;
