import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  createIngredientPrice,
  createPantryItem,
  deleteIngredientPrice,
  deletePantryItem,
  fetchHouseholdDetails,
  fetchHouseholdPriceCatalog,
  fetchPantryItems,
  refreshHouseholdPrices,
  restoreAutomaticPrice,
  updateIngredientPrice,
  updatePantryItem,
} from '../services/api';
import {
  formatCurrency,
  getPriceStatusMeta,
  PANTRY_CATEGORIES,
  SUPPORTED_CURRENCIES,
} from '../utils/mealUtils';

export default function PantryPage() {
  const { householdId } = useParams();

  const [activeTab, setActiveTab] = useState('pantry');
  const [household, setHousehold] = useState(null);
  const [items, setItems] = useState([]);
  const [prices, setPrices] = useState([]);
  const [regionalEstimates, setRegionalEstimates] = useState([]);
  const [priceLocationLabel, setPriceLocationLabel] = useState('India');
  const [refreshingPrices, setRefreshingPrices] = useState(false);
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

  // Ingredient Prices state
  const [priceForm, setPriceForm] = useState({
    name: '',
    priceAmount: '',
    basisQuantity: '1',
    basisUnit: 'kg',
    currency: 'INR',
    source: 'user-entered',
  });
  const [priceFormError, setPriceFormError] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);
  const [editingPriceId, setEditingPriceId] = useState('');
  const [editPriceForm, setEditPriceForm] = useState({
    name: '',
    priceAmount: '',
    basisQuantity: '',
    basisUnit: '',
    currency: 'INR',
    source: 'user-entered',
  });

  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [hhData, pantryList, priceCatalog] = await Promise.all([
        fetchHouseholdDetails(householdId),
        fetchPantryItems(householdId, {
          search: appliedSearch,
          category: categoryFilter,
        }),
        fetchHouseholdPriceCatalog(householdId, { search: appliedSearch }),
      ]);
      setHousehold(hhData);
      setItems(pantryList);
      setPrices(priceCatalog.prices || []);
      setRegionalEstimates(priceCatalog.regionalEstimates || []);
      setPriceLocationLabel(priceCatalog.locationLabel || 'India');
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load household pantry and prices.');
    } finally {
      setLoading(false);
    }
  }, [householdId, appliedSearch, categoryFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
      await loadData();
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

  const handleCreatePrice = async (event) => {
    event.preventDefault();
    setPriceFormError('');
    setSavingPrice(true);
    try {
      await createIngredientPrice(householdId, {
        name: priceForm.name.trim(),
        priceAmount: Number(priceForm.priceAmount),
        basisQuantity: Number(priceForm.basisQuantity),
        basisUnit: priceForm.basisUnit.trim(),
        currency: priceForm.currency,
        source: priceForm.source.trim() || 'user-entered',
      });
      setPriceForm({
        name: '',
        priceAmount: '',
        basisQuantity: '1',
        basisUnit: 'kg',
        currency: priceForm.currency,
        source: priceForm.source,
      });
      await loadData();
    } catch (err) {
      setPriceFormError(err.message || 'Unable to add ingredient price.');
    } finally {
      setSavingPrice(false);
    }
  };

  const startPriceEdit = (entry) => {
    setEditingPriceId(entry.id);
    setEditPriceForm({
      name: entry.name,
      priceAmount: String(entry.priceAmount),
      basisQuantity: String(entry.basisQuantity),
      basisUnit: entry.basisUnit || '',
      currency: entry.currency || 'INR',
      source: entry.source || 'user-entered',
    });
    setActionError('');
  };

  const handleSavePriceEdit = async (priceId) => {
    setBusyId(priceId);
    setActionError('');
    try {
      const updated = await updateIngredientPrice(householdId, priceId, {
        name: editPriceForm.name.trim(),
        priceAmount: Number(editPriceForm.priceAmount),
        basisQuantity: Number(editPriceForm.basisQuantity),
        basisUnit: editPriceForm.basisUnit.trim(),
        currency: editPriceForm.currency,
        source: editPriceForm.source.trim() || 'user-entered',
      });
      setPrices((prev) =>
        prev.map((entry) => (entry.id === updated.id ? updated : entry))
      );
      setEditingPriceId('');
    } catch (err) {
      setActionError(err.message || 'Unable to update ingredient price.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeletePrice = async (priceId) => {
    setBusyId(priceId);
    setActionError('');
    try {
      await deleteIngredientPrice(householdId, priceId);
      await loadData();
    } catch (err) {
      setActionError(err.message || 'Unable to delete ingredient price.');
    } finally {
      setBusyId('');
    }
  };

  const handleRestoreAutomaticPrice = async (priceId) => {
    setBusyId(priceId);
    setActionError('');
    try {
      await restoreAutomaticPrice(householdId, priceId);
      await loadData();
    } catch (err) {
      setActionError(err.message || 'Unable to restore automatic price.');
    } finally {
      setBusyId('');
    }
  };

  const handleRefreshAllPrices = async () => {
    setRefreshingPrices(true);
    setActionError('');
    try {
      const refreshed = await refreshHouseholdPrices(householdId);
      setPrices(refreshed.prices || []);
      setRegionalEstimates(refreshed.regionalEstimates || []);
      if (refreshed.locationLabel) setPriceLocationLabel(refreshed.locationLabel);
    } catch (err) {
      setActionError(err.message || 'Unable to refresh live/regional prices.');
    } finally {
      setRefreshingPrices(false);
    }
  };

  const prefillOverrideFromEstimate = (est) => {
    setPriceForm({
      name: est.name,
      priceAmount: String(est.priceAmount),
      basisQuantity: String(est.basisQuantity),
      basisUnit: est.basisUnit || '',
      currency: est.currency || 'INR',
      source: 'Household manual override',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
              Household Pantry &amp; Ingredient Prices
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Maintain available ingredients and household-entered unit prices for accurate cost estimates.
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

        <div className="flex gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('pantry')}
            className={`rounded-lg px-4 py-2 text-sm font-medium cursor-pointer ${
              activeTab === 'pantry'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Pantry Inventory ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('prices')}
            className={`rounded-lg px-4 py-2 text-sm font-medium cursor-pointer ${
              activeTab === 'prices'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Ingredient Prices ({prices.length})
          </button>
        </div>

        {activeTab === 'pantry' && (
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
        )}

        {activeTab === 'prices' && (
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Manual Price Override &amp; Automatic Estimates
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Automatic regional &amp; live prices use location <strong>{priceLocationLabel}</strong>. Enter a correction below to override any automatic estimate; manual overrides are never overwritten on refresh.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={`/households/${householdId}`}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Change Location
                </Link>
                <button
                  type="button"
                  disabled={refreshingPrices}
                  onClick={handleRefreshAllPrices}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {refreshingPrices ? 'Refreshing...' : 'Refresh Live / Regional Prices'}
                </button>
              </div>
            </div>

            {priceFormError && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {priceFormError}
              </div>
            )}

            <form
              onSubmit={handleCreatePrice}
              className="mt-4 grid gap-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700">
                  Ingredient Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={priceForm.name}
                  onChange={(e) =>
                    setPriceForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="e.g., Chicken"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Price
                </label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  required
                  value={priceForm.priceAmount}
                  onChange={(e) =>
                    setPriceForm((prev) => ({
                      ...prev,
                      priceAmount: e.target.value,
                    }))
                  }
                  placeholder="240"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700">
                  Cur
                </label>
                <select
                  value={priceForm.currency}
                  onChange={(e) =>
                    setPriceForm((prev) => ({ ...prev, currency: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm"
                >
                  {SUPPORTED_CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Basis Qty
                </label>
                <input
                  type="number"
                  step="any"
                  min={0.001}
                  required
                  value={priceForm.basisQuantity}
                  onChange={(e) =>
                    setPriceForm((prev) => ({
                      ...prev,
                      basisQuantity: e.target.value,
                    }))
                  }
                  placeholder="1"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Basis Unit
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={priceForm.basisUnit}
                  onChange={(e) =>
                    setPriceForm((prev) => ({
                      ...prev,
                      basisUnit: e.target.value,
                    }))
                  }
                  placeholder="kg, 500g, l, pcs"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Source
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={priceForm.source}
                  onChange={(e) =>
                    setPriceForm((prev) => ({ ...prev, source: e.target.value }))
                  }
                  placeholder="local shop"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-12 flex justify-end">
                <button
                  type="submit"
                  disabled={savingPrice}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingPrice ? 'Saving Price...' : 'Save Ingredient Price'}
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 sm:flex-row">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                activeTab === 'pantry'
                  ? 'Search pantry ingredients...'
                  : 'Search ingredient prices...'
              }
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

          {activeTab === 'pantry' && (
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
          )}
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
            Loading household data...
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

        {!loading && !error && activeTab === 'pantry' && (
          items.length === 0 ? (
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
          ) : (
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
          )
        )}

        {!loading && !error && activeTab === 'prices' && (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
                <h3 className="text-sm font-semibold text-slate-900">
                  Household Overrides &amp; Cached Live Prices ({prices.length})
                </h3>
              </div>

              {prices.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  No household manual overrides or cached live prices yet. Automatic regional estimates below still power recipe and grocery cost calculations.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {prices.map((entry) => {
                    const isEditing = editingPriceId === entry.id;
                    const badge = getPriceStatusMeta(
                      entry.priceType || 'manual_override',
                      entry.isStale
                    );
                    return (
                      <li key={entry.id} className="p-4 sm:px-6">
                        {isEditing ? (
                          <div className="grid gap-2 sm:grid-cols-12 items-center">
                            <input
                              type="text"
                              value={editPriceForm.name}
                              onChange={(e) =>
                                setEditPriceForm((p) => ({ ...p, name: e.target.value }))
                              }
                              className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                            <input
                              type="number"
                              step="any"
                              min={0}
                              value={editPriceForm.priceAmount}
                              onChange={(e) =>
                                setEditPriceForm((p) => ({
                                  ...p,
                                  priceAmount: e.target.value,
                                }))
                              }
                              className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                            <select
                              value={editPriceForm.currency}
                              onChange={(e) =>
                                setEditPriceForm((p) => ({
                                  ...p,
                                  currency: e.target.value,
                                }))
                              }
                              className="sm:col-span-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                            >
                              {SUPPORTED_CURRENCIES.map((cur) => (
                                <option key={cur} value={cur}>
                                  {cur}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              step="any"
                              min={0.001}
                              value={editPriceForm.basisQuantity}
                              onChange={(e) =>
                                setEditPriceForm((p) => ({
                                  ...p,
                                  basisQuantity: e.target.value,
                                }))
                              }
                              className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                            <input
                              type="text"
                              value={editPriceForm.basisUnit}
                              onChange={(e) =>
                                setEditPriceForm((p) => ({
                                  ...p,
                                  basisUnit: e.target.value,
                                }))
                              }
                              className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                            <div className="sm:col-span-2 flex justify-end gap-2">
                              <button
                                type="button"
                                disabled={busyId === entry.id}
                                onClick={() => handleSavePriceEdit(entry.id)}
                                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPriceId('')}
                                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-semibold text-slate-900">
                                  {entry.name}
                                </p>
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                                  {entry.source}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500">
                                Normalized: <span className="font-mono">{entry.normalizedName}</span>
                                {entry.productName && <> &middot; Product: {entry.productName}</>}
                                {entry.productUrl && (
                                  <>
                                    {' '}
                                    &middot;{' '}
                                    <a
                                      href={entry.productUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="underline text-slate-700"
                                    >
                                      Source link
                                    </a>
                                  </>
                                )}
                                {(entry.fetchedAt || entry.updatedAt) && (
                                  <>
                                    {' '}
                                    &middot; Updated{' '}
                                    {new Date(
                                      entry.fetchedAt || entry.updatedAt
                                    ).toLocaleDateString()}
                                  </>
                                )}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-sm font-semibold text-slate-900">
                                {formatCurrency(entry.priceAmount, entry.currency)} / {entry.basisQuantity}{' '}
                                {entry.basisUnit || 'unit'}
                              </span>
                              <button
                                type="button"
                                onClick={() => startPriceEdit(entry)}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Edit
                              </button>
                              {entry.isManualOverride !== false && (
                                <button
                                  type="button"
                                  disabled={busyId === entry.id}
                                  onClick={() => handleRestoreAutomaticPrice(entry.id)}
                                  className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
                                >
                                  Restore Auto
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyId === entry.id}
                                onClick={() => handleDeletePrice(entry.id)}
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
              )}
            </section>

            {/* Regional Estimates Fallback Table */}
            <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="border-b border-slate-200 bg-sky-50/70 px-4 py-3 sm:px-6">
                <h3 className="text-sm font-semibold text-slate-900">
                  Automatic Regional Market Estimates ({regionalEstimates.length}) &middot;{' '}
                  {priceLocationLabel}
                </h3>
                <p className="text-xs text-slate-600">
                  Used automatically when no manual override or live retailer price applies. Labeled clearly as regional estimates.
                </p>
              </div>

              {regionalEstimates.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  All matching regional items are already overridden or filtered out.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {regionalEstimates.map((est) => (
                    <li
                      key={`${est.id}-${est.unitGroup}`}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-slate-900">{est.name}</p>
                          <span className="rounded-full border border-sky-200 bg-sky-100 px-2.5 py-0.5 text-[11px] font-medium text-sky-800">
                            Regional Estimate ({est.reliability})
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                            {est.locationLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Source: {est.source}
                          {est.updatedAt && (
                            <> &middot; Benchmark {new Date(est.updatedAt).toLocaleDateString()}</>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-sm font-semibold text-slate-900">
                          {formatCurrency(est.priceAmount, est.currency)} / {est.basisQuantity}{' '}
                          {est.basisUnit || 'unit'}
                        </span>
                        <button
                          type="button"
                          onClick={() => prefillOverrideFromEstimate(est)}
                          className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                        >
                          Override Price
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
