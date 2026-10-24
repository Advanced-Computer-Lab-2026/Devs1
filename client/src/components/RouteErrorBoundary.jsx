import { Component } from "react";

// A failed page download should leave navigation available and offer recovery.
export default class RouteErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="route-load-error" role="alert"><h1>This page could not be loaded</h1><p>Your session is still available. Reload to try again.</p><button type="button" className="primary-button" onClick={() => window.location.reload()}>Reload page</button><a className="text-link" href="/home">Return to workspace</a></div>;
  }
}
