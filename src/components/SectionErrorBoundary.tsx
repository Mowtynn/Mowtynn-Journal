import { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";
import { isStaleChunkError, reloadForNewVersion } from "../lib/chunkReload";

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
  sectionName?: string;
  /** Görünür yedek alan yoksa (pencereler) hatayı kısa bir bildirimle haber ver */
  notify?: boolean;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class SectionErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    const msg = (error?.message || '').toLowerCase();
    if (
      msg.includes('cannot listen to the event from the provided iframe') ||
      msg.includes('contentwindow is not available') ||
      msg.includes('speechsynthesis') ||
      msg.includes('speech synthesis')
    ) {
      return { hasError: false, error: null };
    }
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`Uncaught error in ${this.props.sectionName || 'section'}:`, error, errorInfo);
    if (isStaleChunkError(error)) reloadForNewVersion();
    else if (this.props.notify) toast.error(`${this.props.sectionName || 'Pencere'} açılırken bir hata oluştu. Sayfayı yenileyip tekrar dene.`);
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }
      return (
        <div role="alert" className="w-full min-h-[200px] flex flex-col items-center justify-center gap-2 p-6 text-center bg-zinc-900/60 border border-rose-500/25 rounded-2xl">
          <AlertTriangle className="text-rose-400" size={24} aria-hidden />
          <h2 className="text-sm font-bold text-zinc-100">{this.props.sectionName ? `${this.props.sectionName} açılamadı` : 'Bu bölüm açılamadı'}</h2>
          <p className="text-xs text-zinc-400 max-w-sm">Kayıtların duruyor. Tekrar dene; sürerse sayfayı yenile.</p>
          <button type="button" className="btn-secondary mt-2" onClick={() => this.setState({ hasError: false, error: null })}>
            Tekrar dene
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
