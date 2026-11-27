import React from 'react';
import { Shield, Download, Smartphone, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const LoginScreen: React.FC = () => {
  const { signInWithGoogle, authError } = useAuth();
  const { isInstallable, isIOS, install } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = React.useState(false);

  return (
    <div className="min-h-screen bg-[#0E1114] text-[#ECEFF2] flex flex-col justify-between">
      <header className="px-6 py-5 border-b border-white/[0.07] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#181E17] border border-[#4D5D3B] flex items-center justify-center">
            <Shield className="w-4 h-4 text-[#8EA872]" />
          </div>
          <span className="font-display font-semibold tracking-tight text-base text-[#F3F5F7] whitespace-nowrap">
            SIGA-PMT
          </span>
        </div>

        {(isInstallable || isIOS) && (
          <button
            type="button"
            onClick={() => (isInstallable ? install() : setShowIOSModal(true))}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/10 bg-[#15191E] text-xs font-medium text-[#DDE2E7] hover:bg-[#1C2228] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#8EA872]" />
            Instalar aplicativo
          </button>
        )}
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-medium text-[#8EA872] tracking-wide">
              Pelotão de Manutenção e Transporte
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F3F5F7] leading-tight">
              Sistema de Gestão Operacional da Garagem
            </h1>
            <p className="text-sm sm:text-base text-[#9BA3AC] leading-relaxed max-w-xl">
              Controle integrado da frota de viaturas do batalhão com prontuários digitais,
              acompanhamento de disponibilidade, abastecimentos, planos preventivos e fluxo
              auditável de solicitações e aprovações.
            </p>

            <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-[#A9B2BC]">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#7D9662] shrink-0 mt-0.5" />
                <span>Prontuários individuais com visualização 3D interativa por categoria</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#7D9662] shrink-0 mt-0.5" />
                <span>Controle de acesso granular validado no servidor e banco de dados</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#7D9662] shrink-0 mt-0.5" />
                <span>Alertas automáticos de manutenção preventiva por tempo e quilometragem</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#7D9662] shrink-0 mt-0.5" />
                <span>Aplicativo instalável (PWA) com consulta offline e sincronização segura</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-xl border border-white/[0.08] bg-[#14181D] p-7 space-y-6">
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-semibold text-[#F3F5F7]">
                  Acesso autenticado
                </h2>
                <p className="text-xs text-[#9BA3AC] leading-relaxed">
                  Entre com sua conta Google institucional ou pessoal autorizada pelo Chefe da
                  Garagem.
                </p>
              </div>

              {authError && (
                <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200">
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={signInWithGoogle}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-white font-medium text-sm transition-colors flex items-center justify-center gap-3 cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.71 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.5s4.01 9.3 8.97 9.3c5.18 0 8.61-3.64 8.61-8.77 0-.59-.07-1.04-.15-1.93z"
                  />
                </svg>
                Entrar com Google
              </button>

              <div className="pt-4 border-t border-white/[0.07] text-[11px] text-[#7E8791] leading-relaxed">
                O primeiro acesso administrativo configura automaticamente o perfil de Chefe da
                Garagem. Demais militares e padrinhos podem ser pré-cadastrados por e-mail com
                permissões individuais.
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-6 py-4 border-t border-white/[0.06] text-xs text-[#6F7882] flex flex-wrap items-center justify-between gap-2">
        <span>SIGA-PMT · Pelotão de Manutenção e Transporte</span>
        <span>Uso interno do batalhão · Acesso restrito e auditado</span>
      </footer>

      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#15191E] p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#F3F5F7]">
              <Smartphone className="w-5 h-5 text-[#8EA872]" />
              <h3 className="font-display font-semibold text-base">Instalar no iPhone / iPad</h3>
            </div>
            <p className="text-xs text-[#A9B2BC] leading-relaxed">
              1. Toque no botão <strong className="text-white">Compartilhar</strong> na barra do
              Safari.
              <br />
              2. Role para baixo e selecione{' '}
              <strong className="text-white">Adicionar à Tela de Início</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full py-2.5 rounded-lg bg-[#232931] text-xs font-medium text-[#ECEFF2] hover:bg-[#2C343E]"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
