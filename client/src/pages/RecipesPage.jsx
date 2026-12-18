import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import RecipeForm from '../components/RecipeForm';
import {
  createRecipe,
  fetchMyHouseholds,
  fetchRecipes,
} from '../services/api';
import { formatCurrency, RECIPE_CATEGORIES } from '../utils/mealUtils';

export default function RecipesPage() {
  const [recipes, setRecipes] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    totalPages: 1,
    total: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [category, setCategory] = useState('');
  const [dietaryTag, setDietaryTag] = useState('');
  const [page, setPage] = useState(1);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [households, setHouseholds] = useState([]);
  const [selectedHouseholdId, setSelectedHouseholdId] = useState('');
  const [householdsLoaded, setHouseholdsLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchMyHouseholds()
      .then((list) => {
        if (!mounted) return;
        setHouseholds(list || []);
        if (list?.length > 0) {
          setSelectedHouseholdId((prev) => prev || list[0].id);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setHouseholdsLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const loadRecipes = useCallback(async () => {
    if (!householdsLoaded) return;
    setLoading(true);
    try {
      const data = await fetchRecipes({
        page,
        limit: 9,
        search: appliedSearch,
        category,
        dietaryTag,
        householdId: selectedHouseholdId,
      });
      setRecipes(data.recipes);
      setPagination(data.pagination);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load recipes.');
    } finally {
      setLoading(false);
    }
  }, [page, appliedSearch, category, dietaryTag, selectedHouseholdId, householdsLoaded]);

  useEffect(() => {
    loadRecipes();
  }, [loadRecipes]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput);
  };

  const handleCategoryChange = (nextCategory) => {
    setPage(1);
    setCategory(nextCategory);
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setCategory('');
    setDietaryTag('');
    setPage(1);
  };

  const handleCreateRecipe = async (recipeData) => {
    await createRecipe(recipeData);
    setShowCreateForm(false);
    setPage(1);
    await loadRecipes();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Saved Recipe Library
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Browse saved AI and custom recipes, or manually add your own.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              to="/planner"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              AI Meal Planner
            </Link>
            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              {showCreateForm ? 'Close Manual Form' : '+ Add Manual Recipe'}
            </button>
          </div>
        </div>

        {showCreateForm && (
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900 mb-4">
              Create New Recipe
            </h2>
            <RecipeForm
              onSubmit={handleCreateRecipe}
              onCancel={() => setShowCreateForm(false)}
              submitLabel="Create Recipe"
            />
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-col gap-3 sm:flex-row"
          >
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by recipe name, cuisine, or ingredient..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
            <input
              type="text"
              value={dietaryTag}
              onChange={(e) => {
                setPage(1);
                setDietaryTag(e.target.value);
              }}
              placeholder="Dietary tag (e.g. vegan)"
              className="sm:w-48 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              Search
            </button>
            {(appliedSearch || category || dietaryTag) && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Reset
              </button>
            )}
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleCategoryChange('')}
                className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                  category === ''
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All Categories
              </button>
              {RECIPE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-medium capitalize cursor-pointer ${
                    category === cat
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {households.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <label
                  htmlFor="catalogue-household-select"
                  className="font-medium text-slate-600"
                >
                  Live Pricing Household:
                </label>
                <select
                  id="catalogue-household-select"
                  value={selectedHouseholdId}
                  onChange={(e) => setSelectedHouseholdId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                >
                  {households.map((hh) => (
                    <option key={hh.id} value={hh.id}>
                      {hh.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </section>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
            Loading recipes...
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

        {!loading && !error && recipes.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-medium text-slate-800">No recipes found.</p>
            <p className="mt-1 text-sm text-slate-500">
              {appliedSearch || category || dietaryTag
                ? 'Try clearing your search or category filters.'
                : 'Add your first recipe to start building your catalogue.'}
            </p>
          </div>
        )}

        {!loading && !error && recipes.length > 0 && (
          <>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {recipes.map((recipe) => (
                <article
                  key={recipe.id}
                  className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div>
                    {recipe.image ? (
                      <img
                        src={recipe.image}
                        alt={recipe.name}
                        className="h-44 w-full object-cover bg-slate-100"
                      />
                    ) : (
                      <div className="flex h-36 items-center justify-center bg-slate-100 text-xs font-medium uppercase tracking-wider text-slate-400">
                        {recipe.category}
                      </div>
                    )}

                    <div className="p-5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-700">
                          {recipe.category}
                        </span>
                        <span className="text-slate-500">{recipe.cuisine}</span>
                      </div>

                      <h2 className="mt-2 text-lg font-semibold text-slate-900">
                        {recipe.name}
                      </h2>
                      {recipe.description && (
                        <p className="mt-1 line-clamp-2 text-sm text-slate-600">
                          {recipe.description}
                        </p>
                      )}

                      <p className="mt-3 text-xs text-slate-500">
                        {recipe.totalTime} mins &middot; {recipe.servings}{' '}
                        {recipe.servings === 1 ? 'serving' : 'servings'} &middot;{' '}
                        {recipe.ingredients?.length || 0} ingredients
                      </p>

                      {recipe.shoppingList?.summary && (
                        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-600">Est. Shopping Cost:</span>
                            <span className="font-mono font-bold text-slate-900">
                              {recipe.pricing
                                ? formatCurrency(
                                    recipe.shoppingList.summary.totalShoppingCost,
                                    recipe.shoppingList.summary.currency
                                  )
                                : 'Select household'}
                            </span>
                          </div>
                          {recipe.pricing && (
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>
                                Full recipe:{' '}
                                {formatCurrency(
                                  recipe.shoppingList.summary.totalRecipeCost,
                                  recipe.shoppingList.summary.currency
                                )}
                              </span>
                              <span>
                                {recipe.shoppingList.summary.pricedCount}/
                                {recipe.shoppingList.summary.totalItemsCount} priced
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {recipe.dietaryTags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {recipe.dietaryTags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-slate-100 px-5 py-3">
                    <Link
                      to={`/recipes/${recipe.id}`}
                      className="inline-flex w-full items-center justify-center rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      View Recipe
                    </Link>
                  </div>
                </article>
              ))}
            </div>

            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
                <p className="text-slate-600">
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total}{' '}
                  total)
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={!pagination.hasPrevPage}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={!pagination.hasNextPage}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
