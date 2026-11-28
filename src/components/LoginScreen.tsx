import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Shield,
  Smartphone,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

type LoginStep = 'identify' | 'set_password' | 'password';

export const LoginScreen: React.FC = () => {
  const {
    checkUserAccess,
    setInitialPassword,
    signInWithPassword,
    authError,
    clearAuthError,
  } = useAuth();
  const { isInstallable, isIOS, install } = usePWAInstall();

  const [step, setStep] = useState<LoginStep>('identify');
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [identifier, setIdentifier] = useState('');
  const [resolvedUsername, setResolvedUsername] = useState('');
  const [resolvedName, setResolvedName] = useState('');

  // Existing password step
  const [password, setPassword] = useState('');

  // First-access password definition step
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const displayError = localError || authError;

  const resetToIdentify = () => {
    setStep('identify');
    setPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setLocalError(null);
    clearAuthError();
  };

  const handleCheckUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    const trimmed = identifier.trim();
    if (!trimmed) {
      setLocalError('Informe seu nome de usuário.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await checkUserAccess(trimmed);
      setResolvedUsername(result.username || trimmed.toLowerCase());
      setResolvedName(result.displayName || '');
      setShowPassword(false);
      if (result.nextStep === 'set_password') {
        setNewPassword('');
        setConfirmPassword('');
        setStep('set_password');
      } else {
        setPassword('');
        setStep('password');
      }
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetInitialPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    if (newPassword.length < 6) {
      setLocalError('A senha deve conter no mínimo 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setLocalError('A confirmação de senha não confere.');
      return;
    }

    setSubmitting(true);
    try {
      await setInitialPassword(resolvedUsername || identifier.trim(), newPassword);
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    if (!password) {
      setLocalError('Digite sua senha para continuar.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await signInWithPassword(resolvedUsername || identifier.trim(), password);
      if (res.needsPasswordSetup) {
        setResolvedUsername(res.username || identifier.trim().toLowerCase());
        setResolvedName(res.displayName || '');
        setStep('set_password');
      }
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  };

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
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/10 bg-[#15191E] text-xs font-medium text-[#DDE2E7] hover:bg-[#1C2228] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#8EA872]" />
            Instalar aplicativo
          </button>
        )}
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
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

          <div className="lg:col-span-6">
            <div className="rounded-xl border border-white/[0.08] bg-[#14181D] p-6 sm:p-7 space-y-5">
              {step === 'identify' && (
                <form onSubmit={handleCheckUser} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-semibold text-[#F3F5F7]">
                      Acesso ao sistema
                    </h2>
                    <p className="text-xs text-[#9BA3AC] leading-relaxed">
                      Informe seu nome de usuário para continuar. No primeiro acesso, você escolherá
                      sua senha na tela seguinte.
                    </p>
                  </div>

                  {displayError && (
                    <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200">
                      {displayError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-[#B6BEC7] mb-1.5">Usuário</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#6F7882] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        required
                        autoFocus
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="chefe"
                        className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white placeholder:text-[#5B646E] focus:outline-none focus:border-[#6B8250]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] disabled:opacity-60 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    {submitting ? 'Verificando...' : 'Entrar'}
                  </button>

                  <div className="pt-3 border-t border-white/[0.07]">
                    <p className="text-[11px] text-[#7E8791] leading-relaxed">
                      Primeiro acesso do Chefe do PMT: digite{' '}
                      <span className="font-mono-num text-[#B8CC9F]">chefe</span> e clique em{' '}
                      <strong className="text-[#C8D0D8] font-medium">Entrar</strong> para definir
                      sua senha. Novos usuários podem ser cadastrados depois em Administração →
                      Usuários.
                    </p>
                  </div>
                </form>
              )}

              {step === 'set_password' && (
                <form onSubmit={handleSetInitialPassword} className="space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-md bg-[#1C2418] border border-[#4D5D3B]/60 flex items-center justify-center shrink-0">
                        <KeyRound className="w-3.5 h-3.5 text-[#9BB67D]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#F3F5F7] truncate">
                          {resolvedName || resolvedUsername}
                        </div>
                        <div className="text-[11px] font-mono-num text-[#8EA872] truncate">
                          @{resolvedUsername}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={resetToIdentify}
                      className="inline-flex items-center gap-1 text-xs text-[#9BA3AC] hover:text-white shrink-0 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Trocar
                    </button>
                  </div>

                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-semibold text-[#F3F5F7]">
                      Definir senha de acesso
                    </h2>
                    <p className="text-xs text-[#9BA3AC] leading-relaxed">
                      Primeiro acesso identificado. Escolha uma senha pessoal para proteger o
                      sistema.
                    </p>
                  </div>

                  {displayError && (
                    <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200">
                      {displayError}
                    </div>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-[#B6BEC7] mb-1.5">Nova senha</label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoFocus
                          minLength={6}
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Mínimo de 6 caracteres"
                          className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white placeholder:text-[#5B646E] focus:outline-none focus:border-[#6B8250]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7E8791] hover:text-white cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-[#B6BEC7] mb-1.5">Confirmar senha</label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Digite a senha novamente"
                        className="w-full h-11 px-3.5 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white placeholder:text-[#5B646E] focus:outline-none focus:border-[#6B8250]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] disabled:opacity-60 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    {submitting ? 'Salvando senha...' : 'Salvar senha e entrar'}
                  </button>
                </form>
              )}

              {step === 'password' && (
                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-md bg-[#1B2027] border border-white/10 flex items-center justify-center shrink-0">
                        <User className="w-3.5 h-3.5 text-[#8EA872]" />
                      </div>
                      <div className="text-xs font-mono-num text-[#DDE2E7] truncate">
                        @{resolvedUsername}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={resetToIdentify}
                      className="inline-flex items-center gap-1 text-xs text-[#9BA3AC] hover:text-white shrink-0 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Trocar usuário
                    </button>
                  </div>

                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-semibold text-[#F3F5F7]">
                      Informe sua senha
                    </h2>
                    <p className="text-xs text-[#9BA3AC] leading-relaxed">
                      Digite a senha cadastrada para entrar no painel do PMT.
                    </p>
                  </div>

                  {displayError && (
                    <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200">
                      {displayError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-[#B6BEC7] mb-1.5">Senha</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoFocus
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Digite sua senha"
                        className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white placeholder:text-[#5B646E] focus:outline-none focus:border-[#6B8250]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7E8791] hover:text-white cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] disabled:opacity-60 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    {submitting ? 'Autenticando...' : 'Entrar'}
                  </button>
                </form>
              )}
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
