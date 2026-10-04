import { useTheme } from "../context/ThemeContext";

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      className="theme-toggle"
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
      aria-pressed={isDark}
      title={`Switch to ${isDark ? "light" : "dark"} mode`}
    >
      <span className={`theme-option${!isDark ? " is-selected" : ""}`} aria-hidden="true">☼</span>
      <span className={`theme-option${isDark ? " is-selected" : ""}`} aria-hidden="true">☾</span>
    </button>
  );
}
