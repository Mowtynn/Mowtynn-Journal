import { Component, ErrorInfo, ReactNode } from "react";
import { RefreshCcw } from "lucide-react";
import { isStaleChunkError, reloadForNewVersion } from "../lib/chunkReload";

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  errorMsg: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public override state: State = {
    hasError: false,
    errorMsg: ""
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMsg: error.message };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
    if (isStaleChunkError(error)) reloadForNewVersion();
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMsg: "" });
    window.location.reload();
  };

  public override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-4">
          <div role="alert" className="card p-8 max-w-md w-full flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-zinc-100">Beklenmedik Bir Hata Oluştu</h1>
            <p className="text-sm text-zinc-400">Kayıtların duruyor. Uygulamayı yeniden başlat.</p>
            <p className="selectable text-label text-zinc-500 break-words overflow-auto max-h-32">{this.state.errorMsg || "Bilinmeyen bir hata."}</p>
            <button type="button" onClick={this.handleReset} className="btn-primary mt-3 self-start"><RefreshCcw size={16} /> Yeniden Başlat</button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
