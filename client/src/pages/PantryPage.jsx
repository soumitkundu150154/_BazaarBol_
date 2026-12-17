import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  createPantryItem,
  deletePantryItem,
  fetchHouseholdDetails,
  fetchPantryItems,
  updatePantryItem,
} from '../services/api';
import { PANTRY_CATEGORIES } from '../utils/mealUtils';

export default function PantryPage() {
  const { householdId } = useParams();

  const [household, setHousehold] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [addForm, setAddForm] = useState({
    name: '',
    quantity: '',
    unit: '',
    category: 'pantry',
    merge: false,
  });
  const [addError, setAddError] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState('');
  const [editForm, setEditForm] = useState({
    name: '',
    quantity: '',
    unit: '',
    category: 'other',
  });
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadPantry = useCallback(async () => {
    setLoading(true);
    try {
      const [hhData, pantryList] = await Promise.all([
        fetchHouseholdDetails(householdId),
        fetchPantryItems(householdId, {
          search: appliedSearch,
          category: categoryFilter,
        }),
      ]);
      setHousehold(hhData);
      setItems(pantryList);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load household pantry.');
    } finally {
      setLoading(false);
    }
  }, [householdId, appliedSearch, categoryFilter]);

  useEffect(() => {
    loadPantry();
  }, [loadPantry]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setAppliedSearch(searchInput);
  };

  const handleAddSubmit = async (event) => {
    event.preventDefault();
    setAddError('');
    setAdding(true);

    try {
      await createPantryItem(householdId, {
        name: addForm.name.trim(),
        quantity: Number(addForm.quantity),
        unit: addForm.unit.trim(),
        category: addForm.category,
        merge: addForm.merge,
      });
      setAddForm({
        name: '',
        quantity: '',
        unit: '',
        category: addForm.category,
        merge: false,
      });
      await loadPantry();
    } catch (err) {
      setAddError(err.message || 'Unable to add pantry item.');
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setEditForm({
      name: item.name,
      quantity: String(item.quantity),
      unit: item.unit || '',
      category: item.category || 'other',
    });
    setActionError('');
  };

  const handleSaveEdit = async (itemId) => {
    setBusyId(itemId);
    setActionError('');
    try {
      const updated = await updatePantryItem(householdId, itemId, {
        name: editForm.name.trim(),
        quantity: Number(editForm.quantity),
        unit: editForm.unit.trim(),
        category: editForm.category,
      });
      setItems((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setEditingId('');
    } catch (err) {
      setActionError(err.message || 'Unable to update pantry item.');
    } finally {
      setBusyId('');
    }
  };

  const handleQuickQuantity = async (item, delta) => {
    const nextQuantity = Math.max(0, Math.round((item.quantity + delta) * 100) / 100);
    setBusyId(item.id);
    setActionError('');
    try {
      const updated = await updatePantryItem(householdId, item.id, {
        quantity: nextQuantity,
      });
      setItems((prev) =>
        prev.map((entry) => (entry.id === updated.id ? updated : entry))
      );
    } catch (err) {
      setActionError(err.message || 'Unable to update quantity.');
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (itemId) => {
    setBusyId(itemId);
    setActionError('');
    try {
      await deletePantryItem(householdId, itemId);
      setItems((prev) => prev.filter((item) => item.id !== itemId));
    } catch (err) {
      setActionError(err.message || 'Unable to delete pantry item.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link
              to={`/households/${householdId}`}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              &larr; Back to {household?.name || 'Household'}
            </Link>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Household Pantry
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Track available ingredients so BazaarBol can calculate only what is missing.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-sm">
            <Link
              to={`/households/${householdId}/meal-plan`}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Meal Planner
            </Link>
            <Link
              to={`/households/${householdId}/grocery-list`}
              className="rounded-lg bg-slate-900 px-3.5 py-2 font-medium text-white hover:bg-slate-800"
            >
              Grocery List
            </Link>
          </div>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Add Pantry Ingredient
          </h2>

          {addError && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
            >
              {addError}
            </div>
          )}

          <form
            onSubmit={handleAddSubmit}
            className="mt-4 grid gap-3 sm:grid-cols-12"
          >
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700">
                Ingredient Name
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={addForm.name}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="e.g., Basmati rice"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">
                Quantity
              </label>
              <input
                type="number"
                step="any"
                min={0}
                required
                value={addForm.quantity}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, quantity: e.target.value }))
                }
                placeholder="2"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">
                Unit
              </label>
              <input
                type="text"
                maxLength={40}
                value={addForm.unit}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, unit: e.target.value }))
                }
                placeholder="kg, g, ml, pcs"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">
                Category
              </label>
              <select
                value={addForm.category}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, category: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm capitalize"
              >
                {PANTRY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={adding}
                className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {adding ? 'Adding...' : 'Add Item'}
              </button>
            </div>

            <div className="sm:col-span-12">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addForm.merge}
                  onChange={(e) =>
                    setAddForm((prev) => ({ ...prev, merge: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                Merge quantity if ingredient already exists with a compatible unit
              </label>
            </div>
          </form>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 sm:flex-row">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search pantry ingredients..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              Search
            </button>
            {(appliedSearch || categoryFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setCategoryFilter('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Reset
              </button>
            )}
          </form>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCategoryFilter('')}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                categoryFilter === ''
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Categories
            </button>
            {PANTRY_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full px-3 py-1 text-xs font-medium capitalize cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </section>

        {actionError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {actionError}
          </div>
        )}

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
            Loading pantry inventory...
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

        {!loading && !error && items.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-medium text-slate-800">
              No pantry items found.
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {appliedSearch || categoryFilter
                ? 'Try clearing your search or category filter.'
                : 'Add available ingredients above so meal-plan matching can subtract what you already have.'}
            </p>
          </div>
        )}

        {!loading && !error && items.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <ul className="divide-y divide-slate-200">
              {items.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <li key={item.id} className="p-4 sm:px-6">
                    {isEditing ? (
                      <div className="grid gap-3 sm:grid-cols-12 items-center">
                        <input
                          type="text"
                          value={editForm.name}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, name: e.target.value }))
                          }
                          className="sm:col-span-4 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                        />
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={editForm.quantity}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              quantity: e.target.value,
                            }))
                          }
                          className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                        />
                        <input
                          type="text"
                          value={editForm.unit}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, unit: e.target.value }))
                          }
                          placeholder="unit"
                          className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                        />
                        <select
                          value={editForm.category}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              category: e.target.value,
                            }))
                          }
                          className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm capitalize"
                        >
                          {PANTRY_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        <div className="sm:col-span-2 flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleSaveEdit(item.id)}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId('')}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-slate-900">
                              {item.name}
                            </p>
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
                              {item.category}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Normalized: <span className="font-mono">{item.normalizedName}</span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                            <button
                              type="button"
                              disabled={busyId === item.id || item.quantity <= 0}
                              onClick={() => handleQuickQuantity(item, -1)}
                              aria-label={`Decrease ${item.name}`}
                              className="h-6 w-6 rounded border border-slate-300 bg-white text-xs font-bold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              -
                            </button>
                            <span className="min-w-[64px] text-center font-mono text-sm font-semibold text-slate-800">
                              {item.quantity} {item.unit}
                            </span>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => handleQuickQuantity(item, 1)}
                              aria-label={`Increase ${item.name}`}
                              className="h-6 w-6 rounded border border-slate-300 bg-white text-xs font-bold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleDelete(item.id)}
                            className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
