import { Component, ErrorInfo, ReactNode } from "react";
import { AlertCircle, RefreshCcw } from "lucide-react";
import { isStaleChunkError, reloadForNewVersion } from "../lib/chunkReload";

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  errorMsg: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMsg: ""
  };

  public static getDerivedStateFromError(error: Error): State {
    const msg = (error?.message || '').toLowerCase();
    if (
      msg.includes('cannot listen to the event from the provided iframe') ||
      msg.includes('contentwindow is not available') ||
      msg.includes('speechsynthesis') ||
      msg.includes('speech synthesis')
    ) {
      return { hasError: false, errorMsg: "" };
    }
    return { hasError: true, errorMsg: error.message };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
    if (isStaleChunkError(error)) reloadForNewVersion();
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMsg: "" });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-4 font-sans">
          <div role="alert" className="bg-zinc-900/60 border border-rose-500/25 p-6 rounded-2xl max-w-md w-full text-center flex flex-col items-center gap-3">
            <AlertCircle size={28} className="text-rose-400" aria-hidden />
            <h1 className="text-base font-bold text-zinc-100">Beklenmedik bir hata oluştu</h1>
            <p className="text-xs text-zinc-400">Kayıtların duruyor. Uygulamayı yeniden başlat.</p>
            <p className="w-full text-label text-zinc-400 break-words overflow-auto max-h-32 bg-zinc-950 border border-zinc-800/80 p-2.5 rounded-xl">
              {this.state.errorMsg || "Bilinmeyen bir hata."}
            </p>
            <button type="button" onClick={this.handleReset} className="btn-primary w-full">
              <RefreshCcw size={14} /> Yeniden başlat
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
