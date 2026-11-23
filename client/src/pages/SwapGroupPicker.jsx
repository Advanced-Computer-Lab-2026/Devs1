import { useEffect, useId, useRef, useState } from "react";

export default function SwapGroupPicker({ options, value, onChange, label = "Preview group", listLabel = "Destination groups" }) {
  const listId = useId();
  const root = useRef(null);
  const optionRefs = useRef([]);
  const search = useRef({ text: "", time: 0 });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const active = Math.min(activeIndex, options.length - 1);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  useEffect(() => {
    if (open) optionRefs.current[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const choose = (index) => {
    if (!options[index]) return;
    onChange(options[index].value);
    setOpen(false);
  };

  const handleKeyDown = (event) => {
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const index = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
        : !open ? selectedIndex : (active + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      setActiveIndex(index);
      setOpen(true);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open) choose(active);
      else { setActiveIndex(selectedIndex); setOpen(true); }
    } else if (event.key === "Escape") {
      if (open) { event.preventDefault(); setOpen(false); }
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const now = Date.now();
      search.current = { text: (now - search.current.time < 700 ? search.current.text : "") + event.key.toLowerCase(), time: now };
      const index = options.findIndex((option) => option.label.toLowerCase().startsWith(search.current.text));
      if (index !== -1) { setActiveIndex(index); setOpen(true); }
    }
  };

  return (
    <div className={`swap-group-picker${open ? " is-open" : ""}`} ref={root}>
      <button className="swap-group-trigger" type="button" role="combobox" aria-label={label}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onKeyDown={handleKeyDown} onClick={() => { setActiveIndex(selectedIndex); setOpen(!open); }}>
        <span>{options[selectedIndex]?.label}</span>
        <svg className="swap-group-chevron" width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && <div className="swap-group-menu directory-scrollbar" id={listId} role="listbox" aria-label={listLabel}>
        {options.map((option, index) => <div className={`swap-group-option${index === active ? " is-active" : ""}`}
          key={option.value} id={`${listId}-${index}`} role="option" aria-selected={option.value === value}
          ref={(element) => { optionRefs.current[index] = element; }}
          onPointerMove={() => setActiveIndex(index)} onPointerDown={(event) => event.preventDefault()} onClick={() => choose(index)}>
          <span>{option.label}</span>
          {option.value === value && <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>}
        </div>)}
      </div>}
    </div>
  );
}
