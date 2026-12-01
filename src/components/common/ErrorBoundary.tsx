import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertCircle, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  moduleName?: string;
  fallback?: ReactNode | ((error: Error, reset: () => void) => ReactNode);
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showDetails: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      showDetails: false
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({ errorInfo });
    console.error(`[APEC ERP ErrorBoundary] Caught error in ${this.props.moduleName || 'Component'}:`, error, errorInfo);
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      showDetails: false
    });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  toggleDetails = () => {
    this.setState(prev => ({ showDetails: !prev.showDetails }));
  };

  render() {
    if (this.state.hasError) {
      if (typeof this.props.fallback === 'function') {
        return this.props.fallback(this.state.error || new Error('Unknown error'), this.handleReset);
      }
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }

      const moduleName = this.props.moduleName || 'Module';

      return (
        <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/90 border border-rose-500/30 text-slate-100 shadow-2xl space-y-4 my-2">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0 mt-0.5">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-100">
                {moduleName} Temporary Display Issue
              </h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                An unexpected data format or connection issue occurred while rendering this view. The rest of the ERP system remains fully operational.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Component
            </button>

            <button
              type="button"
              onClick={this.toggleDetails}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 text-slate-400 hover:text-slate-200 text-xs font-semibold transition-all cursor-pointer"
            >
              {this.state.showDetails ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" /> Hide Error Details
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" /> View Diagnostic Details
                </>
              )}
            </button>
          </div>

          {this.state.showDetails && this.state.error && (
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-rose-300/90 overflow-x-auto space-y-1">
              <p className="font-bold text-rose-400">Error: {this.state.error.message}</p>
              {this.state.error.stack && (
                <pre className="text-[10px] text-slate-500 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                  {this.state.error.stack}
                </pre>
              )}
            </div>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
