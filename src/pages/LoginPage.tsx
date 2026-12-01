import { useState } from 'react';
import { AlertTriangle, ShieldCheck, KeyRound, PackageCheck, ArrowRight } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

const HERO_IMG = '/src/assets/images/hotel_pantry_editorial_1796117260468.jpg';
const EMBLEM_IMG = '/src/assets/images/hotel_brand_emblem_1796117259777.jpg';

export function LoginPage() {
  const { signInWithGoogle, authLoading, authError } = useApp();
  const [signingIn, setSigningIn] = useState(false);
  const [heroError, setHeroError] = useState(false);
  const [emblemError, setEmblemError] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left: Editorial Pantry Visual */}
      <div className="relative hidden lg:flex flex-col justify-between p-10 bg-slate-900 text-white overflow-hidden">
        {!heroError && (
          <img
            src={HERO_IMG}
            alt="Luxury hotel commercial kitchen pantry"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/55 to-slate-950/40" />

        <div className="relative z-10 flex items-center gap-3">
          {!emblemError ? (
            <img
              src={EMBLEM_IMG}
              alt="Hotel Crest"
              referrerPolicy="no-referrer"
              onError={() => setEmblemError(true)}
              className="w-10 h-10 rounded-lg object-cover border border-amber-400/40"
            />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-amber-600 text-white flex items-center justify-center">
              <PackageCheck className="w-5 h-5" />
            </div>
          )}
          <div>
            <p className="font-display text-base font-semibold tracking-tight">The Grand Aurum Palace</p>
            <p className="text-xs text-slate-300">Kitchen Procurement &amp; Inventory Control</p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-5">
          <h1 className="font-display text-3xl xl:text-4xl font-bold leading-tight text-balance">
            Every ingredient accounted for, from supplier quote to daily closing.
          </h1>
          <p className="text-sm text-slate-200 leading-relaxed">
            Centralized hotel grocery ledger with atomic daily stock reconciliation, GST-inclusive vendor comparison, automated price-hike alerts above 5%, and role-verified Firestore security.
          </p>

          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/15 text-xs">
            <div>
              <p className="font-semibold text-amber-300">Admin Access</p>
              <p className="text-slate-300 mt-1">Full system control, RBAC user roles, audit logs &amp; unlocking.</p>
            </div>
            <div>
              <p className="font-semibold text-amber-300">Manager Access</p>
              <p className="text-slate-300 mt-1">Purchases, supplier rate quotes, price hikes &amp; reports.</p>
            </div>
            <div>
              <p className="font-semibold text-amber-300">Storekeeper</p>
              <p className="text-slate-300 mt-1">Stock In/Out, daily register closing &amp; kitchen notes.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Sign-In Panel */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
              Hotel Grocery Stock &amp; Price Manager
            </p>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Staff Portal Sign In
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Authenticate with your verified Google account. Access permissions are enforced server-side per staff role.
            </p>
          </div>

          {authError && (
            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <div className="space-y-1 break-words">
                <p className="font-semibold">Authentication Error</p>
                <p>{authError}</p>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={authLoading || signingIn}
            onClick={() => void handleLogin()}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-slate-900 hover:bg-slate-800 dark:bg-amber-600 dark:hover:bg-amber-700 text-white font-medium text-sm rounded-lg transition-colors disabled:opacity-50"
          >
            <KeyRound className="w-4 h-4" />
            <span>{signingIn ? 'Connecting to Google...' : 'Continue with Google'}</span>
            <ArrowRight className="w-4 h-4 ml-auto" />
          </button>

          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Role-based permissions for <strong>Admin</strong>, <strong>Manager</strong>, and{' '}
                <strong>Storekeeper</strong> enforced by Cloud Firestore Security Rules.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <PackageCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Bilingual English &amp; Hindi interface with INR (₹) accounting, Indian DD/MM/YYYY dates, and Excel/PDF/CSV exports.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
