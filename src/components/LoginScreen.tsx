import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Smartphone,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import loginFleetBg from '../assets/images/login_fleet_formation_1795889478345.jpg';

type LoginStep = 'login' | 'set_password';

export const LoginScreen: React.FC = () => {
  const { setInitialPassword, signInWithPassword, authError, clearAuthError } = useAuth();
  const { isInstallable, isIOS, install } = usePWAInstall();

  const [step, setStep] = useState<LoginStep>('login');
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // First-access password definition fallback (for newly created users without a password yet)
  const [resolvedUsername, setResolvedUsername] = useState('');
  const [resolvedName, setResolvedName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const displayError = localError || authError;

  const resetToLogin = () => {
    setStep('login');
    setPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setLocalError(null);
    clearAuthError();
  };

  const handleDirectLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    const trimmed = identifier.trim();
    if (!trimmed) {
      setLocalError('Informe seu usuário.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await signInWithPassword(trimmed, password);
      if (res.needsPasswordSetup) {
        setResolvedUsername(res.username || trimmed.toLowerCase());
        setResolvedName(res.displayName || '');
        setNewPassword(password.length >= 6 ? password : '');
        setConfirmPassword('');
        setShowPassword(false);
        setStep('set_password');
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

  return (
    <div className="relative min-h-screen bg-[#070809] text-[#F2F4F6] flex flex-col justify-between overflow-hidden">
      {/* Full-Bleed Blurred Fleet Formation Backdrop with Restrained Opacity & Dark Scrim */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#070809]">
        <img
          src={loginFleetBg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center scale-105 blur-[4px] opacity-40"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#070809]/80 via-[#070809]/55 to-[#070809]/92"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(ellipse_65%_55%_at_50%_46%,transparent_0%,rgba(7,8,9,0.68)_100%)]"
        />
      </div>

      {/* Minimalist Top Bar (optional install action only) */}
      <header className="relative z-10 px-6 sm:px-10 h-16 flex items-center justify-end">
        {(isInstallable || isIOS) && (
          <button
            type="button"
            onClick={() => (isInstallable ? install() : setShowIOSModal(true))}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-sm border border-white/15 bg-[#0B0D10]/55 backdrop-blur-md hover:bg-[#0B0D10]/80 text-xs font-medium text-[#E4E8EC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#95AF70]" />
            Instalar aplicativo
          </button>
        )}
      </header>

      {/* Centered Monolithic Command Identity + Frosted Translucent Login Panel */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 sm:px-8 py-6">
        <div className="w-full max-w-[440px] flex flex-col items-center space-y-7">
          {/* Primary Emphasis: PMT + Pelotão de Manutenção e Transporte (No Logo) */}
          <div className="text-center space-y-2">
            <div className="font-display text-6xl sm:text-7xl font-extrabold tracking-[0.18em] text-white leading-none pl-[0.18em]">
              PMT
            </div>
            <h1 className="font-display text-2xl sm:text-[30px] font-bold tracking-[0.04em] text-[#E6ECE0] leading-tight">
              Pelotão de Manutenção e Transporte
            </h1>
          </div>

          {/* Frosted Translucent Login Monolith */}
          <div className="w-full rounded-sm border border-white/[0.15] bg-[#0B0D10]/60 backdrop-blur-xl p-7 sm:p-8 shadow-[0_28px_80px_rgba(0,0,0,0.72)]">
            {step === 'login' && (
              <form onSubmit={handleDirectLogin} className="space-y-5">
                <div className="border-b border-white/[0.09] pb-4">
                  <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                    Acesso ao Sistema
                  </h2>
                </div>

                {displayError && (
                  <div className="rounded-sm border border-red-500/35 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200">
                    {displayError}
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-username"
                      className="block text-xs font-medium text-[#CFD6DE] mb-2"
                    >
                      Usuário
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#7C858F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-username"
                        type="text"
                        required
                        autoFocus
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        className="w-full h-12 pl-10 pr-4 rounded-sm border border-white/[0.14] bg-[#070809]/70 text-sm text-white focus:outline-none focus:border-[#8AA368] transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-medium text-[#CFD6DE] mb-2"
                    >
                      Senha
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#7C858F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full h-12 pl-10 pr-11 rounded-sm border border-white/[0.14] bg-[#070809]/70 text-sm text-white focus:outline-none focus:border-[#8AA368] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#8D96A0] hover:text-white cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] px-5 py-3 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] disabled:opacity-60 text-white font-semibold text-sm tracking-wide transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{submitting ? 'Entrando...' : 'Entrar'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {step === 'set_password' && (
              <form onSubmit={handleSetInitialPassword} className="space-y-5">
                <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/[0.09]">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {resolvedName || resolvedUsername}
                    </div>
                    <div className="text-xs font-mono-num text-[#A9C284] truncate">
                      @{resolvedUsername}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={resetToLogin}
                    className="inline-flex items-center gap-1.5 text-xs text-[#B6BEC7] hover:text-white shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Voltar
                  </button>
                </div>

                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                    Definir Senha de Acesso
                  </h2>
                  <p className="text-xs text-[#AEB6BF] leading-relaxed">
                    Escolha uma senha pessoal para concluir seu acesso.
                  </p>
                </div>

                {displayError && (
                  <div className="rounded-sm border border-red-500/35 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200">
                    {displayError}
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#CFD6DE] mb-2">
                      Nova senha
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoFocus
                        minLength={6}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full h-12 pl-4 pr-11 rounded-sm border border-white/[0.14] bg-[#070809]/70 text-sm text-white focus:outline-none focus:border-[#8AA368] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#8D96A0] hover:text-white cursor-pointer"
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
                    <label className="block text-xs font-medium text-[#CFD6DE] mb-2">
                      Confirmar senha
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full h-12 px-4 rounded-sm border border-white/[0.14] bg-[#070809]/70 text-sm text-white focus:outline-none focus:border-[#8AA368] transition-colors"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] px-5 py-3 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] disabled:opacity-60 text-white font-semibold text-sm tracking-wide transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {submitting ? 'Salvando senha...' : 'Salvar senha e entrar'}
                </button>
              </form>
            )}
          </div>

          {/* Highlighted Combat Power Motto Directly Beneath the Login Panel */}
          <div className="text-center space-y-2.5 pt-1">
            <div aria-hidden="true" className="w-10 h-[2px] bg-[#8AA368]/85 mx-auto" />
            <p className="font-display text-2xl sm:text-[28px] font-bold tracking-[0.06em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]">
              Viatura é Poder de Combate.
            </p>
          </div>
        </div>
      </main>

      {/* Minimalist Footer */}
      <footer className="relative z-10 px-6 sm:px-10 py-4 border-t border-white/[0.08] text-xs text-[#8D96A0]/80 flex flex-wrap items-center justify-between gap-2">
        <span>PMT · Pelotão de Manutenção e Transporte</span>
        <span>Acesso restrito</span>
      </footer>

      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-sm border border-white/15 bg-[#0C0E11] p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-white">
              <Smartphone className="w-5 h-5 text-[#95AF70]" />
              <h3 className="font-display font-bold text-xl tracking-wide">
                Instalar no iPhone / iPad
              </h3>
            </div>
            <p className="text-xs text-[#9BA3AC] leading-relaxed">
              1. Toque no botão <strong className="text-white">Compartilhar</strong> na barra do
              Safari.
              <br />
              2. Role para baixo e selecione{' '}
              <strong className="text-white">Adicionar à Tela de Início</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full py-2.5 rounded-sm bg-white/10 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
