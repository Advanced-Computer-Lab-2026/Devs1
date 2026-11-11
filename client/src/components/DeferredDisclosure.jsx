import { useState } from "react";

// Defer child effects until the first opening, then retain the mounted subtree
// so closing a section never discards its inputs or existing refresh behavior.
export default function DeferredDisclosure({ summary, children, open = false, onToggle, ...props }) {
  const [hasOpened, setHasOpened] = useState(Boolean(open));
  return <details {...props} open={open} onToggle={(event) => {
    if (event.target !== event.currentTarget) return;
    if (event.currentTarget.open) setHasOpened(true);
    onToggle?.(event);
  }}>
    <summary>{summary}</summary>
    {(hasOpened || open) ? children : null}
  </details>;
}
