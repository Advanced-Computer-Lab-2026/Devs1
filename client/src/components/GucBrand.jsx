/** Veyra's folded V: two paths meeting in a single forward direction. */
export default function GucBrand({ compact = false }) {
  return <span className={`guc-brand${compact ? " guc-brand-compact" : ""}`} aria-label="Veyra Campus">
    <svg className="guc-symbol" viewBox="0 0 72 72" fill="none" aria-hidden="true">
      <path className="veyra-fold" d="M8 17h19l18 38-12 10Z" fill="currentColor" />
      <path className="guc-symbol-slot" d="M45 8h21L39 64H19Z" fill="currentColor" />
      <path d="m19 64 10-21 10 21Z" fill="var(--ui-panel)" opacity=".22" />
    </svg>
    <span className="guc-wordmark"><strong>veyra<span>.</span></strong><small>Campus</small></span>
  </span>;
}
