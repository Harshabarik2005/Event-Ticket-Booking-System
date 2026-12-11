const filterFields = [
  { name: 'name', label: 'Filter by name', maxLength: 120 },
  { name: 'venue', label: 'Filter by venue', maxLength: 120 },
  { name: 'category', label: 'Filter by category', maxLength: 50 },
  { name: 'fromDate', label: 'From date (UTC)', type: 'date' },
  { name: 'toDate', label: 'To date (UTC)', type: 'date' },
  { name: 'minPrice', label: 'Minimum price (INR)', type: 'number', min: 0, step: 0.01, max: 9999999.99 },
  { name: 'maxPrice', label: 'Maximum price (INR)', type: 'number', min: 0, step: 0.01, max: 9999999.99 },
];

export function EventFilters({ onApply }) {
  function apply(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const filters = [...values].map(([name, value]) => [name, value.trim()]).filter(([, value]) => value);
    onApply(new URLSearchParams(filters));
  }

  return (
    <details className="mt-6 rounded-xl border border-stone-200 bg-white px-4 py-3 sm:px-5">
      <summary className="cursor-pointer font-semibold text-emerald-950">Filter events</summary>
      <form onSubmit={apply} onReset={() => onApply(new URLSearchParams())} className="mt-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filterFields.map(({ name, label, ...input }) => (
            <label key={name} className="min-w-0 text-sm font-semibold text-stone-700">
              {label}
              <input name={name} {...input} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2" />
            </label>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-4">
          <button type="submit" className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white">Apply filters</button>
          <button type="reset" className="px-2 font-semibold text-emerald-800 underline underline-offset-4">Clear filters</button>
        </div>
      </form>
    </details>
  );
}
