/** @type {import('tailwindcss').Config} */
export default {
    content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
    darkMode: "class",
    theme: {
        extend: {
            colors: {
                app: "rgb(var(--app) / <alpha-value>)",
                surface: "rgb(var(--surface) / <alpha-value>)",
                "surface-2": "rgb(var(--surface-2) / <alpha-value>)",
                line: "rgb(var(--line) / <alpha-value>)",
                ink: "rgb(var(--ink) / <alpha-value>)",
                muted: "rgb(var(--muted) / <alpha-value>)",
                accent: "rgb(var(--accent) / <alpha-value>)",
                "accent-2": "rgb(var(--accent-2) / <alpha-value>)",
            },
            boxShadow: {
                card: "0 18px 40px -24px rgb(0 0 0 / 0.65)",
            },
        },
    },
    plugins: [],
};
