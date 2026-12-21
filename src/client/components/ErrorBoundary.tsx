import { Component, type ReactNode } from 'react';

/** If a screen crashes, show a way back instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null; key?: string }> {
  state: { error: Error | null; key?: string } = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(props: { resetKey?: string }, state: { error: Error | null; key?: string }) {
    // Moving to another screen clears the error.
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error) {
    console.error('Screen crashed:', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty" role="alert" style={{ padding: '40px 16px', textAlign: 'center' }}>
        <div style={{ fontSize: 44 }}>🖼️</div>
        <h2>Something went sideways</h2>
        <p className="small muted">This screen hit a snag. Reloading gets you the latest version of Mona Lisa.</p>
        <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
          <button className="btn btn-gold" onClick={() => window.location.reload()}>
            Reload
          </button>
          <a className="btn btn-ghost" href="/">
            Home
          </a>
        </div>
      </div>
    );
  }
}
