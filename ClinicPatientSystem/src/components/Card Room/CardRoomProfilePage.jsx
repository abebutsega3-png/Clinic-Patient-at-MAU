import { useEffect, useState } from 'react';
import { ArrowLeft, Building2, Mail, Phone, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../components/context/AuthContext.jsx';

export default function CardRoomProfilePage() {
  const { token } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const loadProfile = async () => {
      try {
        const response = await fetch('/api/card-room/profile', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success || !result.data) {
          throw new Error(result.message || `Unable to load profile (${response.status}).`);
        }
        setProfile(result.data);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(loadError.message || 'Unable to load your profile.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void loadProfile();
    return () => controller.abort();
  }, [token]);

  const details = [
    { label: 'Username', value: profile?.username, icon: UserRound },
    { label: 'Email address', value: profile?.email, icon: Mail },
    { label: 'Phone number', value: profile?.phoneNumber, icon: Phone },
    { label: 'Department', value: profile?.department, icon: Building2 },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link
        to="/card-room"
        className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-700 hover:text-indigo-900"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Back to dashboard
      </Link>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="border-b border-slate-100 bg-slate-50 px-5 py-5 sm:px-7">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Account</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">My Profile</h1>
          <p className="mt-1 text-sm text-slate-500">Your Card Room account information.</p>
        </header>

        {error && (
          <p role="alert" className="m-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </p>
        )}
        {loading ? (
          <p className="p-6 text-sm text-slate-500">Loading profile…</p>
        ) : !error && profile ? (
          <div className="p-5 sm:p-7">
            <div className="mb-6 flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-indigo-50 text-indigo-700">
                {profile.profileImage
                  ? <img src={profile.profileImage} alt="" className="h-full w-full object-cover" />
                  : <UserRound size={28} aria-hidden="true" />}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-slate-900">
                  {profile.name || profile.username || 'Card Room User'}
                </h2>
                <p className="text-sm capitalize text-slate-500">
                  {String(profile.activeRole || profile.role || 'Card Room Staff').replace(/[_-]+/g, ' ')}
                </p>
              </div>
            </div>

            <dl className="grid gap-3 sm:grid-cols-2">
              {details.map(({ label, value, icon: Icon }) => (
                <div key={label} className="rounded-xl border border-slate-200 p-4">
                  <dt className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <Icon size={15} aria-hidden="true" />
                    {label}
                  </dt>
                  <dd className="mt-2 break-words text-sm font-medium text-slate-800">{value || 'Not provided'}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </section>
    </div>
  );
}
