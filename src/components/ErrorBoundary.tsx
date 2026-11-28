import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let display = error?.message || 'Ocorreu um erro inesperado no sistema.';
    try {
      const parsed = JSON.parse(display) as { error?: string; path?: string };
      if (parsed?.error) {
        display = parsed.error.includes('Quota exceeded')
          ? 'Cota diária de leituras do Firestore atingida. A cota é renovada automaticamente no dia seguinte.'
          : `Erro ao comunicar com o banco de dados${parsed.path ? ` (${parsed.path})` : ''}: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: display };
  }

  componentDidCatch(error: Error) {
    console.error('SIGA-PMT ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0E1114] text-[#ECEFF2] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-red-500/25 bg-[#14181D] p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-red-300">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="font-display text-base font-semibold">Falha operacional detectada</h2>
            </div>
            <p className="text-xs text-[#A9B2BC] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Recarregar aplicativo
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
