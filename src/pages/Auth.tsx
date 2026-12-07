import { useState, useEffect } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { auth as sqliteAuth, getSQLiteClient } from '@/integrations/sqlite/client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, AlertCircle, CheckCircle2, ArrowLeft, ArrowRight, UserPlus, Trash2, Mail, KeyRound, User, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { AuthPreview } from '@/components/auth/AuthPreview';
import { VeraLogo } from '@/components/brand/VeraLogo';
import { ThemeToggle } from '@/theme/ThemeToggle';
import iCAILogo from '@/assets/icai-logo.png';
import './auth.css';
import { z } from 'zod';

// Storage keys for Remember Me functionality
const REMEMBER_ME_EMAIL_KEY = 'icai_vera_remember_email';
const REMEMBER_ME_FLAG_KEY = 'icai_vera_remember_me';

// Helper functions for secure storage
const saveRememberedEmail = (email: string) => {
  try {
    localStorage.setItem(REMEMBER_ME_EMAIL_KEY, email);
    localStorage.setItem(REMEMBER_ME_FLAG_KEY, 'true');
  } catch (err) {
    console.error('Failed to save remembered email:', err);
  }
};

const getRememberedEmail = (): string | null => {
  try {
    const isRemembered = localStorage.getItem(REMEMBER_ME_FLAG_KEY) === 'true';
    if (isRemembered) {
      return localStorage.getItem(REMEMBER_ME_EMAIL_KEY);
    }
  } catch (err) {
    console.error('Failed to retrieve remembered email:', err);
  }
  return null;
};

const clearRememberedEmail = () => {
  try {
    localStorage.removeItem(REMEMBER_ME_EMAIL_KEY);
    localStorage.removeItem(REMEMBER_ME_FLAG_KEY);
  } catch (err) {
    console.error('Failed to clear remembered email:', err);
  }
};

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const signupSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ['confirmPassword'],
});

const resetPasswordSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
});

const updatePasswordSchema = z.object({
  password: z.string().min(6, 'Password must be at least 6 characters'),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ['confirmPassword'],
});

// A password box with its key icon and a show / hide button. Only the box's type changes.
function PasswordControl(props: Omit<React.ComponentProps<typeof Input>, 'type' | 'className'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-control">
      <KeyRound aria-hidden="true" />
      <Input {...props} type={visible ? 'text' : 'password'} className="auth-has-eye" />
      <button type="button" className="auth-eye" aria-label={visible ? 'Hide password' : 'Show password'} aria-controls={props.id}
        aria-pressed={visible} onClick={() => setVisible((v) => !v)}>
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </button>
    </div>
  );
}

const SUPPORT_MIN_PASSWORD = 10;

// Hidden super-admin ("support") sign-in. No visible control opens it; Ctrl+Shift+Alt+S does.
// The first use on an install sets the support password; later uses log in with it.
function SupportLoginDialog({ open, onOpenChange, onSignIn }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSignIn: (password: string) => Promise<{ error: Error | null }>;
}) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPassword('');
    setConfirm('');
    setDialogError(null);
    setConfigured(null);
    let cancelled = false;
    getSQLiteClient().supportStatus().then(({ data, error }) => {
      if (cancelled) return;
      if (error) setDialogError(error.message);
      setConfigured(Boolean(data?.configured));
    }).catch((err) => {
      if (!cancelled) setDialogError(err instanceof Error ? err.message : 'Support status unavailable');
    });
    return () => { cancelled = true; };
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDialogError(null);
    if (configured === null) return;
    if (!configured) {
      if (password.length < SUPPORT_MIN_PASSWORD) {
        setDialogError(`Support password must be at least ${SUPPORT_MIN_PASSWORD} characters`);
        return;
      }
      if (password !== confirm) {
        setDialogError("Passwords don't match");
        return;
      }
    } else if (!password) {
      setDialogError('Enter the support password');
      return;
    }
    setBusy(true);
    try {
      if (!configured) {
        const { error } = await getSQLiteClient().supportSetup(password);
        if (error) {
          setDialogError(error.message);
          return;
        }
      }
      const { error } = await onSignIn(password);
      if (error) {
        setDialogError(error.message || 'Support login failed');
        return;
      }
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{configured === false ? 'Set support password' : 'Support sign-in'}</DialogTitle>
          <DialogDescription>
            {configured === false
              ? `Set the support password for this installation (at least ${SUPPORT_MIN_PASSWORD} characters). It can be set only once.`
              : 'Sign in with the support password.'}
          </DialogDescription>
        </DialogHeader>
        {configured === null && !dialogError ? (
          <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="support-password">Support password</Label>
              <PasswordControl id="support-password" value={password} autoFocus autoComplete="off"
                onChange={(e) => setPassword(e.target.value)} required />
            </div>
            {configured === false && (
              <div className="space-y-1">
                <Label htmlFor="support-password-confirm">Confirm support password</Label>
                <PasswordControl id="support-password-confirm" value={confirm} autoComplete="off"
                  onChange={(e) => setConfirm(e.target.value)} required />
              </div>
            )}
            {dialogError && (
              <p role="alert" className="text-sm text-destructive dark:text-danger-ink">{dialogError}</p>
            )}
            <Button type="submit" className="w-full" disabled={busy || configured === null}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {configured === false ? 'Set password and sign in' : 'Sign in'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function Auth() {
  const { user, loading, role, signIn, signInSupport, signUp } = useAuth();
  const [signupAllowed, setSignupAllowed] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState('login');
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [showUpdatePassword, setShowUpdatePassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  // Signup form state
  const [signupFullName, setSignupFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');

  // Forgot password state
  const [resetEmail, setResetEmail] = useState('');

  // Update password state
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Public sign-up is offered only while no user exists yet (first-run setup); the main process enforces it.
  useEffect(() => {
    let cancelled = false;
    getSQLiteClient().signupAllowed().then(({ data }) => {
      if (!cancelled) setSignupAllowed(Boolean(data?.allowed));
    }).catch(() => {
      if (!cancelled) setSignupAllowed(false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!signupAllowed && activeTab === 'signup') setActiveTab('login');
  }, [signupAllowed, activeTab]);

  // Hidden support sign-in shortcut: Ctrl+Shift+Alt+S.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.altKey && (e.code === 'KeyS' || e.key.toLowerCase() === 's')) {
        e.preventDefault();
        setSupportOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Load remembered email on component mount
  useEffect(() => {
    const rememberedEmail = getRememberedEmail();
    if (rememberedEmail) {
      setLoginEmail(rememberedEmail);
      setRememberMe(true);
    }
  }, []);

  // Check for password reset flow - handle token exchange
  useEffect(() => {
    const handlePasswordReset = async () => {
      const isReset = searchParams.get('reset') === 'true';
      
      if (isReset) {
        // Check if we have hash params (token from email link)
        const hashParams = new URLSearchParams(window.location.hash.substring(1));
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        const type = hashParams.get('type');
        
        if (accessToken && type === 'recovery') {
          // Password reset handled by SQLite auth
          // Note: Password reset flow may need to be implemented differently for SQLite
          // For now, we'll skip the token exchange
          setError('Password reset via email link not yet supported in SQLite. Please contact administrator.');
          
          if (error) {
            setError('Password reset link has expired or is invalid. Please request a new one.');
            setShowForgotPassword(true);
            return;
          }
          
          // Clear hash from URL
          window.history.replaceState(null, '', window.location.pathname + '?reset=true');
        }
        
        setShowUpdatePassword(true);
      }
    };
    
    handlePasswordReset();
  }, [searchParams]);

  // Redirect if already logged in (but not during password reset)
  if (user && !loading && !showUpdatePassword) {
    // An admin lands on the Admin tab of the Dashboard.
    return <Navigate to={role === 'admin' ? '/?view=admin' : '/'} replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    try {
      loginSchema.parse({ email: loginEmail, password: loginPassword });
    } catch (err) {
      if (err instanceof z.ZodError) {
        setError(err.errors[0].message);
        return;
      }
    }

    setIsSubmitting(true);
    const { error: signInError } = await signIn(loginEmail, loginPassword);
    setIsSubmitting(false);

    if (signInError) {
      if (signInError.message.includes('Invalid login credentials')) {
        setError('Invalid email or password. Please try again.');
      } else {
        setError(signInError.message);
      }
    } else {
      // Save email if Remember Me is checked
      if (rememberMe) {
        saveRememberedEmail(loginEmail);
      } else {
        clearRememberedEmail();
      }
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    try {
      signupSchema.parse({
        fullName: signupFullName,
        email: signupEmail,
        password: signupPassword,
        confirmPassword: signupConfirmPassword,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        setError(err.errors[0].message);
        return;
      }
    }

    setIsSubmitting(true);
    const { error: signUpError, awaitingRole } = await signUp(signupEmail, signupPassword, signupFullName);
    setIsSubmitting(false);

    if (signUpError) {
      if (signUpError.message.includes('already registered')) {
        setError('This email is already registered. Please log in instead.');
      } else {
        setError(signUpError.message);
      }
    } else if (awaitingRole) {
      setActiveTab('login');
      setLoginEmail(signupEmail);
      setSignupPassword('');
      setSignupConfirmPassword('');
      setSuccessMessage('Account created. Ask your Admin to assign a role, then sign in.');
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    try {
      resetPasswordSchema.parse({ email: resetEmail });
    } catch (err) {
      if (err instanceof z.ZodError) {
        setError(err.errors[0].message);
        return;
      }
    }

    setIsSubmitting(true);
    // Password reset via email not yet implemented in SQLite
    const resetError = new Error('Password reset via email not yet supported. Please contact administrator.');
    // const { error: resetError } = await sqliteAuth.resetPasswordForEmail(resetEmail, {
    //   redirectTo: `${window.location.origin}/auth?reset=true`,
    // });
    setIsSubmitting(false);

    if (resetError) {
      setError(resetError.message);
    } else {
      setSuccessMessage('Password reset link sent! Check your email inbox.');
      setResetEmail('');
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    try {
      updatePasswordSchema.parse({ password: newPassword, confirmPassword: confirmNewPassword });
    } catch (err) {
      if (err instanceof z.ZodError) {
        setError(err.errors[0].message);
        return;
      }
    }

    setIsSubmitting(true);
    const { error: updateError } = await sqliteAuth.updateUser({
      data: { password: newPassword },
    });
    setIsSubmitting(false);

    if (updateError) {
      setError(updateError.message);
    } else {
      setSuccessMessage('Password updated successfully! You can now log in with your new password.');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowUpdatePassword(false);
      // Sign out so user can log in with new password
      await sqliteAuth.signOut();
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const showTabs = !showUpdatePassword && !showForgotPassword;

  return (
    <div className="auth-split">
      <svg className="auth-waves" viewBox="0 0 1440 320" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0,224 C240,160 420,300 720,236 C1000,176 1180,120 1440,200 L1440,320 L0,320 Z" fill="rgba(37,99,235,0.10)" />
        <path d="M0,264 C300,200 520,320 820,262 C1080,214 1240,180 1440,244 L1440,320 L0,320 Z" fill="rgba(37,99,235,0.14)" />
      </svg>

      <header className="auth-top">
        <img src={iCAILogo} alt="The Institute of Chartered Accountants of India" className="auth-emblem" />
        <span className="auth-top-rule" aria-hidden="true" />
        <div className="auth-brand">
          <h1><VeraLogo className="auth-brand-logo" /></h1>
          <p>Professional audit management for chartered accountants</p>
        </div>
        <div className="ml-auto flex items-center gap-4"><Link to="/about" className="text-xs text-primary hover:underline">About ICAI VERA</Link><ThemeToggle /></div>
      </header>

      <div className="auth-stage">
        <section className="auth-hero" aria-label="ICAI VERA">
          <AuthPreview />
        </section>

        <section className="auth-main">
        <div className="auth-middle">
        <div className="auth-form animate-fade-in">
          <div className="auth-badge" aria-hidden="true"><ShieldCheck /></div>
          {showTabs && (
            <div className="auth-heading">
              <h2 className="auth-title">{activeTab === 'login' ? 'Sign In to VERA' : 'Create your account'}</h2>
              <p className="auth-subtitle">
                {activeTab === 'login' ? 'Welcome back. Sign in to continue to your engagements' : 'Set up ICAI VERA for your practice'}
              </p>
            </div>
          )}
          {showUpdatePassword ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold text-foreground">Update Password</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Enter your new password below.
                </p>
              </div>

              {/* Error Display */}
              {error && (
                <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 flex items-start gap-2">
                  <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                  <p className="text-sm text-destructive dark:text-danger-ink">{error}</p>
                </div>
              )}

              {/* Success Display */}
              {successMessage && (
                <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/20 flex items-start gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                  <p className="text-sm text-green-600">{successMessage}</p>
                </div>
              )}

              <form onSubmit={handleUpdatePassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="new-password">New Password</Label>
                  <Input
                    id="new-password"
                    type="password"
                    placeholder="••••••••"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-new-password">Confirm New Password</Label>
                  <Input
                    id="confirm-new-password"
                    type="password"
                    placeholder="••••••••"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Updating...
                    </>
                  ) : (
                    'Update Password'
                  )}
                </Button>
              </form>
            </div>
          ) : showForgotPassword ? (
            <div className="space-y-4">
              <button
                onClick={() => {
                  setShowForgotPassword(false);
                  setError(null);
                  setSuccessMessage(null);
                }}
                className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to login
              </button>
              
              <div>
                <h2 className="text-xl font-semibold text-foreground">Reset Password</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Enter your email and we'll send you a reset link.
                </p>
              </div>

              {/* Error Display */}
              {error && (
                <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 flex items-start gap-2">
                  <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                  <p className="text-sm text-destructive dark:text-danger-ink">{error}</p>
                </div>
              )}

              {/* Success Display */}
              {successMessage && (
                <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/20 flex items-start gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                  <p className="text-sm text-green-600">{successMessage}</p>
                </div>
              )}

              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="reset-email">Email</Label>
                  <Input
                    id="reset-email"
                    type="email"
                    placeholder="you@firm.com"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    'Send Reset Link'
                  )}
                </Button>
              </form>
            </div>
          ) : (
            <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v); setError(null); setSuccessMessage(null); }} className="w-full">

              {/* Error Display */}
              {error && (
                <div className="mt-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20 flex items-start gap-2">
                  <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                  <p className="text-sm text-destructive dark:text-danger-ink">{error}</p>
                </div>
              )}

              {/* Success Display */}
              {successMessage && (
                <div className="mt-4 p-3 rounded-lg bg-green-500/10 border border-green-500/20 flex items-start gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                  <p className="text-sm text-green-600">{successMessage}</p>
                </div>
              )}

              {/* Login Form */}
              <TabsContent value="login" className="auth-panel" tabIndex={-1}>
                <form onSubmit={handleLogin} className="auth-fields">
                  <div>
                    <div className="auth-label-row">
                      <Label htmlFor="login-email" className="auth-label">Email</Label>
                    </div>
                    <div className="auth-control">
                      <Mail aria-hidden="true" />
                      <Input
                        id="login-email"
                        type="email"
                        placeholder="you@firm.com"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <div className="auth-label-row">
                      <Label htmlFor="login-password" className="auth-label">Password</Label>
                      <button
                        type="button"
                        onClick={() => {
                          setShowForgotPassword(true);
                          setError(null);
                          setSuccessMessage(null);
                        }}
                        className="auth-link"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <PasswordControl
                      id="login-password"
                      placeholder="••••••••"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      required
                    />
                  </div>

                  {/* Remember Me Checkbox */}
                  <div className="auth-remember">
                    <Checkbox
                      id="remember-me"
                      checked={rememberMe}
                      onCheckedChange={(checked) => setRememberMe(checked as boolean)}
                    />
                    <Label htmlFor="remember-me">
                      Remember this email
                    </Label>
                    {rememberMe && loginEmail && (
                      <button
                        type="button"
                        onClick={() => {
                          clearRememberedEmail();
                          setRememberMe(false);
                          setLoginEmail('');
                        }}
                        className="auth-clear"
                        title="Clear saved email"
                        aria-label="Clear saved email"
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <Button type="submit" className="auth-submit" disabled={isSubmitting}>
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Signing in...
                      </>
                    ) : (
                      <>Sign In<ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></>
                    )}
                  </Button>
                  {/* Always shown. Public sign-up is open only on a first-run install; otherwise accounts are created by an administrator (T-118). */}
                  <div className="auth-or" aria-hidden="true"><span>or</span></div>
                  <button type="button" className="auth-secondary" onClick={() => {
                    setSuccessMessage(null);
                    if (signupAllowed) { setActiveTab('signup'); setError(null); }
                    else setError('Sign-up is closed on this installation. Ask your administrator to create your account.');
                  }}>
                    <UserPlus aria-hidden="true" />Create an Account
                  </button>
                </form>
              </TabsContent>

              {/* Signup Form (first-run only) */}
              {signupAllowed && (
              <TabsContent value="signup" className="auth-panel auth-signup" tabIndex={-1}>
                <form onSubmit={handleSignup} className="auth-fields">
                  <div>
                    <div className="auth-label-row">
                      <Label htmlFor="signup-name" className="auth-label">Full Name</Label>
                    </div>
                    <div className="auth-control">
                      <User aria-hidden="true" />
                      <Input
                        id="signup-name"
                        type="text"
                        placeholder="CA Your Name"
                        value={signupFullName}
                        onChange={(e) => setSignupFullName(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <div className="auth-label-row">
                      <Label htmlFor="signup-email" className="auth-label">Email</Label>
                    </div>
                    <div className="auth-control">
                      <Mail aria-hidden="true" />
                      <Input
                        id="signup-email"
                        type="email"
                        placeholder="you@firm.com"
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <div className="auth-label-row">
                      <Label htmlFor="signup-password" className="auth-label">Password</Label>
                    </div>
                    <PasswordControl
                      id="signup-password"
                      placeholder="••••••••"
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <div className="auth-label-row">
                      <Label htmlFor="signup-confirm" className="auth-label">Confirm Password</Label>
                    </div>
                    <PasswordControl
                      id="signup-confirm"
                      placeholder="••••••••"
                      value={signupConfirmPassword}
                      onChange={(e) => setSignupConfirmPassword(e.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" className="auth-submit" disabled={isSubmitting}>
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Creating account...
                      </>
                    ) : (
                      'Create Account'
                    )}
                  </Button>
                  <button type="button" className="auth-secondary" onClick={() => { setActiveTab('login'); setError(null); setSuccessMessage(null); }}>
                    <ArrowLeft aria-hidden="true" />Back to Sign In
                  </button>
                </form>
              </TabsContent>
              )}
            </Tabs>
          )}
        </div>
        </div>

        {signupAllowed && (
          <p className="auth-terms">
            By signing up, you agree to our <span>Terms of Service</span> and <span>Privacy Policy</span>.
          </p>
        )}
        </section>
      </div>
      <SupportLoginDialog open={supportOpen} onOpenChange={setSupportOpen} onSignIn={signInSupport} />
    </div>
  );
}
