import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { fetchHouseholdDetails } from '../services/api';

export default function HouseholdDetailsPage() {
  const { householdId } = useParams();

  const [household, setHousehold] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadDetails = async () => {
      setLoading(true);
      try {
        const data = await fetchHouseholdDetails(householdId);
        if (isMounted) {
          setHousehold(data);
          setError('');
        }
      } catch (err) {
        if (isMounted) {
          setError(err.message || 'Unable to load household details.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadDetails();

    return () => {
      isMounted = false;
    };
  }, [householdId]);

  const handleCopyInviteCode = async () => {
    if (!household?.inviteCode) {
      return;
    }
    try {
      await navigator.clipboard.writeText(household.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts.
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
        <div>
          <Link
            to="/households"
            className="text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            &larr; Back to Households
          </Link>
        </div>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            Loading household details...
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        {!loading && !error && household && (
          <>
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    {household.name}
                  </h1>
                  {household.description && (
                    <p className="mt-1 text-sm text-slate-600">
                      {household.description}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-slate-500">
                    Created by {household.createdBy?.name || 'Member'}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      to={`/households/${household.id}/meal-plan`}
                      className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Weekly Meal Planner
                    </Link>
                    <Link
                      to={`/households/${household.id}/pantry`}
                      className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Pantry Inventory
                    </Link>
                    <Link
                      to={`/households/${household.id}/grocery-list`}
                      className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Grocery List
                    </Link>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Invite Code
                  </p>
                  <div className="mt-1 flex items-center gap-3">
                    <span className="font-mono text-lg font-bold tracking-wider text-slate-900">
                      {household.inviteCode}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyInviteCode}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">
                  Members ({household.members.length})
                </h2>
              </div>

              <ul className="mt-4 divide-y divide-slate-200">
                {household.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{member.name}</p>
                      <p className="text-xs text-slate-500">{member.email}</p>
                    </div>

                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                        member.role === 'owner'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {member.role}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
