import { Component, type ReactNode } from 'react';

/** If anything in the UI crashes, show the error instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) { return { error }; }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'var(--sans)', maxWidth: 820 }}>
        <h2 style={{ marginTop: 0 }}>BoliQC hit an error</h2>
        <p>Your data is saved. Copy the text below and send it to the developer, then press Reload.</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: 'var(--surface-2)', padding: 12, borderRadius: 8, fontSize: 12 }}>
          {String(this.state.error?.stack ?? this.state.error)}
        </pre>
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}
