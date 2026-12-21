import { CHANNEL_LABELS, CHANNEL_ORDER } from '../engine/channels';
import { AGE_BANDS, AGE_BAND_LABELS, CONDITIONS } from '../engine/types';
import { EMPTY_FILTERS, isFiltered, type Filters } from '../state/filters';
import { FLAG_LABELS } from './labels';

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  categories: string[];
  showSearch?: boolean;
}

export function FilterBar({ filters, onChange, categories, showSearch = true }: Props) {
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
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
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
        <span>Current channel</span>
        <select value={filters.currentChannel} onChange={(e) => set('currentChannel', e.target.value as Filters['currentChannel'])}>
          <option value="all">All channels</option>
          {CHANNEL_ORDER.map((c) => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}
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
