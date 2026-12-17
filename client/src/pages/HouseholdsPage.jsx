import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  createHousehold,
  fetchMyHouseholds,
  joinHousehold,
} from '../services/api';

export default function HouseholdsPage() {
  const navigate = useNavigate();

  const [households, setHouseholds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [createForm, setCreateForm] = useState({ name: '', description: '' });
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const [inviteCode, setInviteCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadHouseholds = async () => {
      try {
        const list = await fetchMyHouseholds();
        if (isMounted) {
          setHouseholds(list);
          setLoadError('');
        }
      } catch (err) {
        if (isMounted) {
          setLoadError(err.message || 'Unable to load households.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadHouseholds();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleCreateSubmit = async (event) => {
    event.preventDefault();
    setCreateError('');
    setCreating(true);

    try {
      const created = await createHousehold(createForm);
      setHouseholds((prev) => [created, ...prev]);
      setCreateForm({ name: '', description: '' });
      navigate(`/households/${created.id}`);
    } catch (err) {
      setCreateError(err.message || 'Unable to create household.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinSubmit = async (event) => {
    event.preventDefault();
    setJoinError('');
    setJoining(true);

    try {
      const joined = await joinHousehold({ inviteCode });
      setHouseholds((prev) => {
        const exists = prev.some((item) => item.id === joined.id);
        return exists
          ? prev.map((item) => (item.id === joined.id ? joined : item))
          : [joined, ...prev];
      });
      setInviteCode('');
      navigate(`/households/${joined.id}`);
    } catch (err) {
      setJoinError(err.message || 'Unable to join household.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Your Households
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create a new household or join an existing one with an invite code.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">
              Create a Household
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Start a shared space and invite household members.
            </p>

            {createError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="household-name"
                  className="block text-sm font-medium text-slate-700"
                >
                  Household Name
                </label>
                <input
                  id="household-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={createForm.name}
                  onChange={(e) =>
                    setCreateForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="Maple Street Apartment"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="household-description"
                  className="block text-sm font-medium text-slate-700"
                >
                  Description <span className="text-slate-400">(optional)</span>
                </label>
                <input
                  id="household-description"
                  type="text"
                  maxLength={300}
                  value={createForm.description}
                  onChange={(e) =>
                    setCreateForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder="Shared flat kitchen and groceries"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {creating ? 'Creating...' : 'Create Household'}
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">
              Join a Household
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Enter the 8-character invite code shared by a household member.
            </p>

            {joinError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {joinError}
              </div>
            )}

            <form onSubmit={handleJoinSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="invite-code"
                  className="block text-sm font-medium text-slate-700"
                >
                  Invite Code
                </label>
                <input
                  id="invite-code"
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="e.g. A7K9M2QP"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase tracking-wider text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={joining}
                className="w-full rounded-lg border border-slate-900 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
              >
                {joining ? 'Joining...' : 'Join Household'}
              </button>
            </form>
          </section>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            My Households
          </h2>

          {loading && (
            <p className="mt-3 text-sm text-slate-500">Loading households...</p>
          )}

          {!loading && loadError && (
            <p className="mt-3 text-sm text-rose-600">{loadError}</p>
          )}

          {!loading && !loadError && households.length === 0 && (
            <p className="mt-3 text-sm text-slate-500">
              You do not belong to any households yet. Create one or join with an
              invite code above.
            </p>
          )}

          {!loading && !loadError && households.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-200">
              {households.map((household) => (
                <li
                  key={household.id}
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      {household.name}
                    </h3>
                    {household.description && (
                      <p className="mt-0.5 text-sm text-slate-600">
                        {household.description}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-slate-500">
                      Members: {household.memberCount} &middot; Invite code:{' '}
                      <span className="font-mono font-semibold text-slate-700">
                        {household.inviteCode}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/households/${household.id}/meal-plan`}
                      className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Meal Plan
                    </Link>
                    <Link
                      to={`/households/${household.id}/pantry`}
                      className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Pantry
                    </Link>
                    <Link
                      to={`/households/${household.id}/grocery-list`}
                      className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Grocery List
                    </Link>
                    <Link
                      to={`/households/${household.id}`}
                      className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Details
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
