// Uses the application's shared circular spinner. Inline by default so it can
// be used inside table cells, buttons and other existing semantic containers.
export default function LoadingIndicator({ children }) {
  return <span className="loading-indicator" role="status">{children}</span>;
}
