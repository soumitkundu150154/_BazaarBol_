import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  fetchCookingSessionById,
  fetchHouseholdDetails,
  updateCookingSession,
} from '../services/api';

const formatCountdown = (totalSeconds) => {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
};

const extractSuggestedMinutesFromStep = (text = '') => {
  const matches = [];
  const regex = /(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)\b/gi;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const mins = Number(match[1]);
    if (Number.isFinite(mins) && mins > 0 && mins <= 300) {
      matches.push(mins);
    }
  }
  return [...new Set(matches)].slice(0, 3);
};

const playTimerAlertTone = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [0, 0.22, 0.44].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now + offset);
      gain.gain.setValueAtTime(0.12, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.17);
    });
  } catch {
    // Ignore audio context restrictions cleanly.
  }
};

export default function CookingModePage() {
  const { householdId, sessionId } = useParams();
  const navigate = useNavigate();

  const [household, setHousehold] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [checkedIngredients, setCheckedIngredients] = useState({});

  // Independent client-side multi-timer state (no external timer API required)
  const [timers, setTimers] = useState([]);
  const [timerForm, setTimerForm] = useState({
    label: '',
    minutes: '5',
    seconds: '0',
  });
  const [finishedNotices, setFinishedNotices] = useState([]);
  const nextTimerIdRef = useRef(1);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const [hhData, sessionData] = await Promise.all([
        fetchHouseholdDetails(householdId),
        fetchCookingSessionById(householdId, sessionId),
      ]);
      setHousehold(hhData);
      setSession(sessionData);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load cooking session.');
    } finally {
      setLoading(false);
    }
  }, [householdId, sessionId]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  // 1-second local interval driving all running timers concurrently
  const hasRunningTimers = useMemo(
    () => timers.some((t) => t.status === 'running'),
    [timers]
  );

  useEffect(() => {
    if (!hasRunningTimers) return undefined;

    const interval = setInterval(() => {
      const newlyFinished = [];
      setTimers((prev) =>
        prev.map((timer) => {
          if (timer.status !== 'running') return timer;
          const nextRemaining = Math.max(0, timer.remainingSeconds - 1);
          if (nextRemaining === 0) {
            newlyFinished.push({
              id: `${timer.id}-${Date.now()}`,
              label: timer.label,
            });
            return {
              ...timer,
              remainingSeconds: 0,
              status: 'finished',
            };
          }
          return {
            ...timer,
            remainingSeconds: nextRemaining,
          };
        })
      );

      if (newlyFinished.length > 0) {
        playTimerAlertTone();
        setFinishedNotices((prev) => [...newlyFinished, ...prev].slice(0, 5));
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [hasRunningTimers]);

  const applySessionUpdate = async (updates) => {
    if (!session) return;
    setSaving(true);
    setError('');
    try {
      const updated = await updateCookingSession(householdId, session.id, updates);
      setSession(updated);
    } catch (err) {
      setError(err.message || 'Unable to update cooking progress.');
    } finally {
      setSaving(false);
    }
  };

  const instructions = useMemo(() => session?.recipe?.instructions || [], [session]);
  const totalSteps = instructions.length || session?.totalSteps || 1;
  const currentStepIndex = Math.min(
    Math.max(0, session?.currentStepIndex ?? 0),
    totalSteps - 1
  );
  const completedSet = useMemo(
    () => new Set(session?.completedSteps || []),
    [session?.completedSteps]
  );
  const currentStepText = instructions[currentStepIndex] || '';
  const isCurrentStepCompleted = completedSet.has(currentStepIndex);
  const suggestedStepMinutes = useMemo(
    () => extractSuggestedMinutesFromStep(currentStepText),
    [currentStepText]
  );

  const handleGoToStep = (index) => {
    if (index < 0 || index >= totalSteps) return;
    applySessionUpdate({ currentStepIndex: index });
  };

  const handleToggleCurrentStep = () => {
    applySessionUpdate({ toggleStepIndex: currentStepIndex });
  };

  const handleNextOrFinish = () => {
    const nextCompleted = [...completedSet];
    if (!completedSet.has(currentStepIndex)) {
      nextCompleted.push(currentStepIndex);
    }

    if (currentStepIndex < totalSteps - 1) {
      applySessionUpdate({
        completedSteps: nextCompleted,
        currentStepIndex: currentStepIndex + 1,
      });
    } else {
      applySessionUpdate({
        completedSteps: nextCompleted,
        status: 'completed',
      });
    }
  };

  const handleCompleteNow = () => {
    const allIndices = Array.from({ length: totalSteps }, (_, idx) => idx);
    applySessionUpdate({
      completedSteps: allIndices,
      status: 'completed',
    });
  };

  const handleAbandonSession = async () => {
    await applySessionUpdate({ status: 'abandoned' });
    navigate(`/recipes/${session?.recipe?.id || ''}`, { replace: true });
  };

  const handleRestartSession = () => {
    setCheckedIngredients({});
    applySessionUpdate({ restart: true });
  };

  const handleResumeSession = () => {
    applySessionUpdate({ status: 'active' });
  };

  const handleServingsDelta = (delta) => {
    if (!session) return;
    const next = Math.max(1, Math.min(100, session.servings + delta));
    if (next !== session.servings) {
      applySessionUpdate({ servings: next });
    }
  };

  const addTimer = ({ label, totalSeconds, autoStart = true }) => {
    if (totalSeconds <= 0) return;
    const id = nextTimerIdRef.current++;
    setTimers((prev) => [
      {
        id,
        label: label || `Timer ${id}`,
        durationSeconds: totalSeconds,
        remainingSeconds: totalSeconds,
        status: autoStart ? 'running' : 'paused',
      },
      ...prev,
    ]);
  };

  const handleCreateCustomTimer = (event) => {
    event.preventDefault();
    const mins = Math.max(0, Number(timerForm.minutes) || 0);
    const secs = Math.max(0, Number(timerForm.seconds) || 0);
    const totalSeconds = Math.round(mins * 60 + secs);
    if (totalSeconds <= 0) return;
    addTimer({
      label: timerForm.label.trim() || `Step ${currentStepIndex + 1} Timer`,
      totalSeconds,
      autoStart: true,
    });
    setTimerForm({ label: '', minutes: '5', seconds: '0' });
  };

  const handleTimerAction = (timerId, action) => {
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== timerId) return t;
        if (action === 'pause') return { ...t, status: 'paused' };
        if (action === 'resume') {
          return t.remainingSeconds > 0 ? { ...t, status: 'running' } : t;
        }
        if (action === 'reset') {
          return {
            ...t,
            remainingSeconds: t.durationSeconds,
            status: 'paused',
          };
        }
        return t;
      })
    );
  };

  const handleRemoveTimer = (timerId) => {
    setTimers((prev) => prev.filter((t) => t.id !== timerId));
  };

  const toggleIngredientCheck = (idx) => {
    setCheckedIngredients((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {session?.recipe?.id ? (
              <Link
                to={`/recipes/${session.recipe.id}`}
                className="font-medium text-slate-600 hover:text-slate-900"
              >
                &larr; Back to Recipe
              </Link>
            ) : (
              <Link
                to={`/households/${householdId}`}
                className="font-medium text-slate-600 hover:text-slate-900"
              >
                &larr; Back to Household
              </Link>
            )}
            {session?.mealPlanId && (
              <Link
                to={`/households/${householdId}/meal-plan`}
                className="text-slate-600 hover:text-slate-900 underline"
              >
                Meal Planner
              </Link>
            )}
          </div>

          {session && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-slate-200 px-2.5 py-1 font-medium text-slate-800">
                {household?.name || 'Household'}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 font-semibold capitalize ${
                  session.status === 'completed'
                    ? 'bg-emerald-100 text-emerald-800'
                    : session.status === 'abandoned'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-sky-100 text-sky-800'
                }`}
              >
                {session.status}
              </span>
            </div>
          )}
        </div>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            Loading cooking assistant...
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        {finishedNotices.length > 0 && (
          <div
            role="status"
            className="rounded-xl border border-amber-400 bg-amber-50 p-4 shadow-sm space-y-2"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-amber-900">
                Timer Finished!
              </p>
              <button
                type="button"
                onClick={() => setFinishedNotices([])}
                className="text-xs font-medium text-amber-800 underline cursor-pointer"
              >
                Dismiss All
              </button>
            </div>
            <ul className="space-y-1 text-xs text-amber-900">
              {finishedNotices.map((notice) => (
                <li key={notice.id}>
                  &bull; <strong>{notice.label}</strong> has completed!
                </li>
              ))}
            </ul>
          </div>
        )}

        {!loading && session && (
          <>
            {/* Recipe Banner + Servings + Progress Bar */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    {session.recipe?.name || 'Cooking Session'}
                  </h1>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Prep {session.recipe?.preparationTime ?? 0}m &middot; Cook{' '}
                    {session.recipe?.cookingTime ?? 0}m &middot;{' '}
                    {session.completedSteps.length} / {totalSteps} steps completed (
                    {session.progressPercentage}%)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm">
                    <span className="text-xs text-slate-600">Servings:</span>
                    <button
                      type="button"
                      disabled={saving || session.servings <= 1}
                      onClick={() => handleServingsDelta(-1)}
                      className="h-7 w-7 rounded border border-slate-300 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="w-7 text-center font-mono font-bold text-slate-900">
                      {session.servings}
                    </span>
                    <button
                      type="button"
                      disabled={saving || session.servings >= 100}
                      onClick={() => handleServingsDelta(1)}
                      className="h-7 w-7 rounded border border-slate-300 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      +
                    </button>
                  </div>

                  {session.status === 'active' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleAbandonSession}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                    >
                      Abandon Session
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${session.progressPercentage}%` }}
                  />
                </div>

                {session.status === 'active' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {instructions.map((_, idx) => {
                      const done = completedSet.has(idx);
                      const isCurrent = idx === currentStepIndex;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleGoToStep(idx)}
                          className={`h-8 min-w-[2rem] rounded-lg px-2 text-xs font-semibold cursor-pointer ${
                            isCurrent
                              ? 'bg-slate-900 text-white ring-2 ring-slate-400'
                              : done
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {idx + 1}
                          {done ? ' ✓' : ''}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Abandoned Session Banner */}
            {session.status === 'abandoned' && (
              <section className="rounded-xl border border-amber-300 bg-amber-50 p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-amber-900">
                    Session Abandoned
                  </h2>
                  <p className="mt-1 text-sm text-amber-800">
                    This cooking session for <strong>{session.recipe?.name}</strong> was left on step{' '}
                    {currentStepIndex + 1} of {totalSteps}. You can resume where you stopped or restart from Step 1.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleResumeSession}
                    className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Resume Where I Left Off
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleRestartSession}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Restart Fresh
                  </button>
                </div>
              </section>
            )}

            {/* Completion Screen */}
            {session.status === 'completed' ? (
              <section className="rounded-2xl border border-emerald-300 bg-white p-8 text-center shadow-sm space-y-5">
                <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl font-bold text-emerald-700">
                  ✓
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Cooking Complete &middot; Status: {session.status}
                  </p>
                  <h2 className="text-2xl font-bold text-slate-900">
                    {session.recipe?.name}
                  </h2>
                  <p className="text-sm text-slate-600">
                    All {totalSteps} {totalSteps === 1 ? 'step' : 'steps'} finished for{' '}
                    {session.servings} {session.servings === 1 ? 'serving' : 'servings'} (
                    {session.completedSteps.length} / {totalSteps} steps marked completed).
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleRestartSession}
                    className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Restart Recipe
                  </button>
                  {session.recipe?.id && (
                    <Link
                      to={`/recipes/${session.recipe.id}`}
                      className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Return to Recipe
                    </Link>
                  )}
                  <Link
                    to={`/households/${householdId}/meal-plan`}
                    className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Meal Planner
                  </Link>
                </div>
              </section>
            ) : (
              /* Active Step-by-Step Cooking Interface + Ingredients + Timers */
              session.status === 'active' && (
                <div className="grid gap-6 lg:grid-cols-12">
                  {/* Left: Main Step Card + Ingredients */}
                  <div className="lg:col-span-7 space-y-6">
                    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                          Step {currentStepIndex + 1} of {totalSteps}
                        </span>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={handleToggleCurrentStep}
                          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                            isCurrentStepCompleted
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {isCurrentStepCompleted
                            ? '✓ Step Completed'
                            : 'Mark Step Completed'}
                        </button>
                      </div>

                      <p className="text-lg sm:text-xl leading-relaxed text-slate-900 font-medium min-h-[5rem]">
                        {currentStepText || 'No instruction text for this step.'}
                      </p>

                      {suggestedStepMinutes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                          <span className="text-slate-600">Detected step timer:</span>
                          {suggestedStepMinutes.map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() =>
                                addTimer({
                                  label: `Step ${currentStepIndex + 1} (${mins}m)`,
                                  totalSeconds: Math.round(mins * 60),
                                  autoStart: true,
                                })
                              }
                              className="rounded-md bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800 cursor-pointer"
                            >
                              + Start {mins} min Timer
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
                        <button
                          type="button"
                          disabled={saving || currentStepIndex === 0}
                          onClick={() => handleGoToStep(currentStepIndex - 1)}
                          className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        >
                          &larr; Previous Step
                        </button>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleCompleteNow}
                            className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                          >
                            Finish All
                          </button>

                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleNextOrFinish}
                            className="rounded-lg bg-slate-900 px-6 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            {currentStepIndex < totalSteps - 1
                              ? 'Complete & Next Step →'
                              : 'Complete Cooking ✓'}
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Scaled Ingredients Checklist */}
                    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold text-slate-900">
                          Ingredients ({session.servings}{' '}
                          {session.servings === 1 ? 'serving' : 'servings'})
                        </h2>
                        <span className="text-xs text-slate-500">
                          Tap to check off while prepping
                        </span>
                      </div>

                      <ul className="divide-y divide-slate-100">
                        {(session.recipe?.ingredients || []).map((ing, idx) => {
                          const checked = Boolean(checkedIngredients[idx]);
                          return (
                            <li key={idx} className="py-2.5 first:pt-0 last:pb-0">
                              <label className="flex items-center justify-between gap-3 cursor-pointer text-sm">
                                <span className="flex items-center gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleIngredientCheck(idx)}
                                    className="h-4 w-4 rounded border-slate-300"
                                  />
                                  <span
                                    className={
                                      checked
                                        ? 'line-through text-slate-400'
                                        : 'font-medium text-slate-800'
                                    }
                                  >
                                    {ing.name}
                                  </span>
                                </span>
                                <span className="font-mono text-xs font-semibold text-slate-700">
                                  {ing.quantity} {ing.unit}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  </div>

                  {/* Right: Multi-Timer Panel */}
                  <aside className="lg:col-span-5">
                    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                      <div>
                        <h2 className="text-lg font-semibold text-slate-900">
                          Cooking Timers
                        </h2>
                        <p className="text-xs text-slate-500">
                          Run multiple independent timers locally for boiling, simmering, or resting.
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {[1, 5, 10, 15, 20].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() =>
                              addTimer({
                                label: `${mins} min Timer`,
                                totalSeconds: mins * 60,
                                autoStart: true,
                              })
                            }
                            className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            + {mins}m
                          </button>
                        ))}
                      </div>

                      <form onSubmit={handleCreateCustomTimer} className="space-y-2.5">
                        <input
                          type="text"
                          maxLength={60}
                          value={timerForm.label}
                          onChange={(e) =>
                            setTimerForm((prev) => ({
                              ...prev,
                              label: e.target.value,
                            }))
                          }
                          placeholder="Timer label (e.g., Simmer gravy)"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600">
                              Minutes
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="300"
                              value={timerForm.minutes}
                              onChange={(e) =>
                                setTimerForm((prev) => ({
                                  ...prev,
                                  minutes: e.target.value,
                                }))
                              }
                              className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600">
                              Seconds
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="59"
                              value={timerForm.seconds}
                              onChange={(e) =>
                                setTimerForm((prev) => ({
                                  ...prev,
                                  seconds: e.target.value,
                                }))
                              }
                              className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div className="flex items-end">
                            <button
                              type="submit"
                              className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                            >
                              Start Timer
                            </button>
                          </div>
                        </div>
                      </form>

                      {timers.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                          No active timers yet. Use a preset above or start a custom timer.
                        </p>
                      ) : (
                        <ul className="space-y-3">
                          {timers.map((timer) => {
                            const pct =
                              timer.durationSeconds > 0
                                ? Math.round(
                                    (timer.remainingSeconds / timer.durationSeconds) *
                                      100
                                  )
                                : 0;
                            return (
                              <li
                                key={timer.id}
                                className={`rounded-lg border p-3.5 space-y-2 ${
                                  timer.status === 'finished'
                                    ? 'border-amber-400 bg-amber-50'
                                    : 'border-slate-200 bg-slate-50'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-semibold text-slate-900 truncate">
                                    {timer.label}
                                  </span>
                                  <span
                                    className={`font-mono text-lg font-bold ${
                                      timer.status === 'finished'
                                        ? 'text-amber-700'
                                        : 'text-slate-900'
                                    }`}
                                  >
                                    {formatCountdown(timer.remainingSeconds)}
                                  </span>
                                </div>

                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                  <div
                                    className={`h-full transition-all ${
                                      timer.status === 'finished'
                                        ? 'bg-amber-500'
                                        : 'bg-slate-800'
                                    }`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                                  <div className="flex items-center gap-1.5">
                                    {timer.status === 'running' ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleTimerAction(timer.id, 'pause')
                                        }
                                        className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                                      >
                                        Pause
                                      </button>
                                    ) : (
                                      timer.remainingSeconds > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleTimerAction(timer.id, 'resume')
                                          }
                                          className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800 cursor-pointer"
                                        >
                                          Resume
                                        </button>
                                      )
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleTimerAction(timer.id, 'reset')
                                      }
                                      className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                                    >
                                      Reset
                                    </button>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTimer(timer.id)}
                                    className="text-rose-700 underline cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </section>
                  </aside>
                </div>
              )
            )}
          </>
        )}
      </main>
    </div>
  );
}
