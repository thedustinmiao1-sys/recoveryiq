import { CHANNEL_ORDER, CHANNEL_SHORT } from '../engine/channels';
import { AGE_BANDS, AGE_BAND_LABELS, CONDITIONS } from '../engine/types';
import { EMPTY_FILTERS, isFiltered, type Filters } from '../state/filters';
import { FLAG_LABELS } from './labels';
import { categoryLabel } from '../data/synthetic';

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  categories: string[];
  regions: string[];
  showSearch?: boolean;
  /** Hide the store/warehouse selector on pages that are already scoped to one site type. */
  showSite?: boolean;
}

export function FilterBar({ filters, onChange, categories, regions, showSearch = true, showSite = true }: Props) {
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => onChange({ ...filters, [k]: v });
  return (
    <div className="filter-bar" role="search">
      {showSearch && (
        <label className="field grow">
          <span>Search</span>
          <input type="search" placeholder="Record, SKU, product or location" value={filters.search} onChange={(e) => set('search', e.target.value)} />
        </label>
      )}
      <label className="field">
        <span>Category</span>
        <select value={filters.category} onChange={(e) => set('category', e.target.value)}>
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
        </select>
      </label>
      {regions.length > 0 && (
        <label className="field">
          <span>Region</span>
          <select value={filters.region} onChange={(e) => set('region', e.target.value)}>
            <option value="all">All regions</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
      )}
      {showSite && (
        <label className="field">
          <span>Site</span>
          <select value={filters.site} onChange={(e) => set('site', e.target.value as Filters['site'])}>
            <option value="all">Stores and warehouses</option>
            <option value="store">Stores</option>
            <option value="warehouse">Warehouses</option>
          </select>
        </label>
      )}
      <label className="field">
        <span>Age</span>
        <select value={filters.ageBand} onChange={(e) => set('ageBand', e.target.value as Filters['ageBand'])}>
          <option value="all">All ages</option>
          {AGE_BANDS.map((b) => <option key={b} value={b}>{AGE_BAND_LABELS[b]}</option>)}
        </select>
      </label>
      <label className="field">
        <span>Condition</span>
        <select value={filters.condition} onChange={(e) => set('condition', e.target.value as Filters['condition'])}>
          <option value="all">All conditions</option>
          {CONDITIONS.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
        </select>
      </label>
      <label className="field">
        <span>Today's route</span>
        <select value={filters.currentChannel} onChange={(e) => set('currentChannel', e.target.value as Filters['currentChannel'])}>
          <option value="all">All channels</option>
          {CHANNEL_ORDER.map((c) => <option key={c} value={c}>{CHANNEL_SHORT[c]}</option>)}
          <option value="none">Not recorded</option>
        </select>
      </label>
      <label className="field">
        <span>Exceptions</span>
        <select value={filters.exception} onChange={(e) => set('exception', e.target.value as Filters['exception'])}>
          <option value="all">All lots</option>
          <option value="any_flag">Any flag</option>
          <option value="no_flag">No flags</option>
          {(Object.keys(FLAG_LABELS) as (keyof typeof FLAG_LABELS)[]).map((f) => <option key={f} value={f}>{FLAG_LABELS[f]}</option>)}
        </select>
      </label>
      <button className="btn ghost" disabled={!isFiltered(filters)} onClick={() => onChange(EMPTY_FILTERS)}>
        Clear filters
      </button>
    </div>
  );
}
