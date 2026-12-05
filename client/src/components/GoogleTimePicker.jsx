import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatTime } from "../utils/timeFormat";
import {
  getEndTimeOptions,
  getWholeTimeOptions,
  parseFlexibleTimeInput,
} from "../utils/studentEventFormat";
import "./studentEvents.css";

export default function GoogleTimePicker({
  id,
  value = "",
  onChange,
  label,
  placeholder = "Select time",
  disabled = false,
  allowEmpty = false,
  emptyLabel = "No end time",
  referenceTime = "",
  sameDay = true,
}) {
  const uid = useId().replaceAll(":", "");
  const listboxId = `gcal-time-listbox-${uid}`;
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const listboxRef = useRef(null);
  const navigatedRef = useRef(false);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState(null);

  const baseOptions = useMemo(() => {
    const timed = referenceTime
      ? getEndTimeOptions({ startTime: referenceTime, sameDay, currentValue: value })
      : getWholeTimeOptions(value);
    if (allowEmpty) {
      return [{ value: "", label: emptyLabel, duration: "Optional" }, ...timed];
    }
    return timed;
  }, [referenceTime, sameDay, value, allowEmpty, emptyLabel]);

  const options = useMemo(() => {
    if (draft === null) return baseOptions;
    const query = draft.trim().toLowerCase();
    if (!query) return baseOptions;
    const parsed = parseFlexibleTimeInput(query);
    const filtered = baseOptions.filter((option) => {
      if (!option.value) return false;
      const normalizedLabel = option.label.toLowerCase();
      return (
        normalizedLabel.includes(query) ||
        normalizedLabel.replace(/\s+/g, "").includes(query.replace(/\s+/g, "")) ||
        option.value.includes(query) ||
        (parsed && option.value === parsed)
      );
    });
    return filtered.length > 0 ? filtered : baseOptions;
  }, [baseOptions, draft]);

  const displayValue = draft !== null ? draft : value ? formatTime(value) : "";

  const computeMenuPosition = useCallback(() => {
    const anchor = containerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuHeight = 264;
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const width = Math.max(rect.width, referenceTime ? 228 : 176);
    const clampedLeft = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - width - 8)
    );
    const maxHeight = Math.max(
      140,
      Math.min(menuHeight, openUpward ? spaceAbove : spaceBelow)
    );

    setMenuStyle({
      position: "fixed",
      left: `${clampedLeft}px`,
      width: `${width}px`,
      maxHeight: `${maxHeight}px`,
      ...(openUpward
        ? { bottom: `${window.innerHeight - rect.top + 4}px` }
        : { top: `${rect.bottom + 4}px` }),
    });
  }, [referenceTime]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    computeMenuPosition();
    const handleReposition = () => computeMenuPosition();
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, computeMenuPosition]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutsidePointer = (event) => {
      if (
        containerRef.current?.contains(event.target) ||
        listboxRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", handleOutsidePointer);
    return () => document.removeEventListener("mousedown", handleOutsidePointer);
  }, [open]);

  useEffect(() => {
    if (!open || !listboxRef.current) return;
    const targetIdx =
      activeIndex >= 0 && activeIndex < options.length
        ? activeIndex
        : options.findIndex((item) => item.value === value);
    if (targetIdx < 0) return;
    const node = listboxRef.current.children[targetIdx];
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [open, activeIndex, options, value]);

  const openMenu = () => {
    if (disabled) return;
    navigatedRef.current = false;
    const selectedIdx = baseOptions.findIndex((item) => item.value === value);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
    setOpen(true);
    window.requestAnimationFrame(() => {
      if (!listboxRef.current) return;
      const idx = selectedIdx >= 0 ? selectedIdx : 0;
      const row = listboxRef.current.children[idx];
      if (row) {
        listboxRef.current.scrollTop = Math.max(0, row.offsetTop - 48);
      }
    });
  };

  const commitOption = (nextValue) => {
    navigatedRef.current = false;
    setDraft(null);
    setOpen(false);
    onChange(nextValue);
  };

  const commitTypedValue = () => {
    if (draft === null) return;
    const trimmed = draft.trim();
    setDraft(null);
    if (!trimmed) {
      if (allowEmpty) onChange("");
      return;
    }
    const parsed = parseFlexibleTimeInput(trimmed);
    if (parsed) {
      onChange(parsed);
    }
  };

  const handleKeyDown = (event) => {
    if (disabled) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        navigatedRef.current = true;
        setActiveIndex((prev) =>
          options.length === 0 ? -1 : (prev + 1 + options.length) % options.length
        );
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        navigatedRef.current = true;
        setActiveIndex((prev) =>
          options.length === 0 ? -1 : (prev - 1 + options.length) % options.length
        );
      }
      return;
    }

    if (event.key === "Enter") {
      if (open) {
        event.preventDefault();
        if (navigatedRef.current && activeIndex >= 0 && options[activeIndex]) {
          commitOption(options[activeIndex].value);
          return;
        }
        if (draft !== null) {
          const parsed = parseFlexibleTimeInput(draft);
          if (parsed) {
            commitOption(parsed);
            return;
          }
          if (!draft.trim() && allowEmpty) {
            commitOption("");
            return;
          }
        }
        if (activeIndex >= 0 && options[activeIndex]) {
          commitOption(options[activeIndex].value);
        } else {
          setOpen(false);
          setDraft(null);
        }
      } else if (draft !== null) {
        event.preventDefault();
        commitTypedValue();
      }
      return;
    }

    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      navigatedRef.current = false;
      setOpen(false);
      setDraft(null);
      return;
    }

    if (event.key === "Tab") {
      commitTypedValue();
      setOpen(false);
    }
  };

  const activeOptionId =
    open && activeIndex >= 0 && options[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div
      ref={containerRef}
      className={`gcal-time-picker${open ? " is-open" : ""}${disabled ? " is-disabled" : ""}`}
    >
      <span className="gcal-time-icon" aria-hidden="true">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </span>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        className="gcal-time-input"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={displayValue}
        disabled={disabled}
        onFocus={() => {
          if (!open) openMenu();
        }}
        onClick={() => {
          if (!open) openMenu();
        }}
        onChange={(event) => {
          const text = event.target.value;
          navigatedRef.current = false;
          setDraft(text);
          if (!open) setOpen(true);
          setActiveIndex(0);
        }}
        onBlur={() => {
          commitTypedValue();
          setOpen(false);
        }}
        onKeyDown={handleKeyDown}
      />
      {allowEmpty && value && !disabled && (
        <button
          type="button"
          className="gcal-time-clear"
          aria-label={`Clear ${label}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            navigatedRef.current = false;
            setDraft(null);
            onChange("");
            setOpen(false);
          }}
        >
          ✕
        </button>
      )}
      <button
        type="button"
        className="gcal-time-chevron"
        tabIndex={-1}
        aria-label={`Toggle ${label} options`}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            inputRef.current?.focus();
            openMenu();
          }
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open &&
        menuStyle &&
        createPortal(
          <ul
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            aria-label={`${label} options`}
            className="gcal-time-listbox"
            style={menuStyle}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              const isActive = index === activeIndex;
              return (
                <li
                  key={option.value || "__empty__"}
                  id={`${listboxId}-opt-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`gcal-time-option${isSelected ? " is-selected" : ""}${
                    isActive ? " is-active" : ""
                  }${!option.value ? " is-empty-option" : ""}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => {
                    navigatedRef.current = true;
                    setActiveIndex(index);
                  }}
                  onClick={() => commitOption(option.value)}
                >
                  <span className="gcal-time-option-label">{option.label}</span>
                  <span className="gcal-time-option-right">
                    {option.duration && (
                      <span className="gcal-time-option-duration">({option.duration})</span>
                    )}
                    {isSelected && (
                      <svg className="gcal-time-option-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>,
          document.body
        )}
    </div>
  );
}
