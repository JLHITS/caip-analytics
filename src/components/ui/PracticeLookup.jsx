import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X, Building2, Users, MapPin, Loader2 } from 'lucide-react';
import { loadPracticeList, searchPracticeList } from '../../data/practiceList';

/**
 * Practice lookup component with searchable dropdown
 * Allows users to search by ODS code or postcode and auto-fill practice details.
 * With a `searchFn` of its own it can look for other things, named by `what`.
 */
const PracticeLookup = ({
  onSelect,
  className = '',
  showLabel = true,
  helperText = 'Select a practice to auto-fill ODS code and population',
  searchFn = null,
  searchDescription,
  placeholder = 'e.g., A81001 or TS18 1HU',
  what = 'practices',
  inputLabel,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [practiceCount, setPracticeCount] = useState(null);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);
  const searchRequestRef = useRef(0);

  // Download the practice list before it is needed, unless this box searches another one
  useEffect(() => {
    if (searchFn) return;
    loadPracticeList()
      .then((practices) => setPracticeCount(practices.length))
      .catch(() => {}); // The search itself says if the list cannot be loaded.
  }, [searchFn]);

  // Search when query changes
  useEffect(() => {
    let mounted = true;

    const runSearch = async () => {
      if (query.length < 2) {
        setResults([]);
        setIsOpen(false);
        setIsSearching(false);
        return;
      }

      const requestId = searchRequestRef.current + 1;
      searchRequestRef.current = requestId;
      setIsSearching(true);
      setSearchFailed(false);

      try {
        const matches = await (searchFn || searchPracticeList)(query, 50);

        if (!mounted || searchRequestRef.current !== requestId) return;
        setResults(Array.isArray(matches) ? matches : []);
        setIsOpen(Array.isArray(matches) && matches.length > 0);
        setHighlightedIndex(0);
      } catch (error) {
        if (!mounted || searchRequestRef.current !== requestId) return;
        console.error('Practice lookup search failed:', error);
        setSearchFailed(true);
        setResults([]);
        setIsOpen(false);
      } finally {
        if (mounted && searchRequestRef.current === requestId) {
          setIsSearching(false);
        }
      }
    };

    runSearch();

    return () => {
      mounted = false;
    };
  }, [query, searchFn]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target) &&
        inputRef.current &&
        !inputRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Handle keyboard navigation
  const handleKeyDown = useCallback((e) => {
    if (!isOpen) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex(prev =>
          prev < results.length - 1 ? prev + 1 : prev
        );
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex(prev => (prev > 0 ? prev - 1 : 0));
        break;
      case 'Enter':
        e.preventDefault();
        if (results[highlightedIndex]) {
          handleSelect(results[highlightedIndex]);
        }
        break;
      case 'Escape':
        setIsOpen(false);
        break;
      default:
        break;
    }
  }, [isOpen, results, highlightedIndex]);

  // Handle practice selection
  const handleSelect = (practice) => {
    onSelect(practice);
    setQuery('');
    setIsOpen(false);
  };

  // Clear search
  const handleClear = () => {
    setQuery('');
    setResults([]);
    setIsOpen(false);
    inputRef.current?.focus();
  };

  return (
    <div className={`relative ${className}`}>
      {showLabel && (
        <label className="block text-sm font-medium text-slate-700 mb-1">
          <span className="flex items-center gap-2">
            <Building2 size={14} />
            Find Your Practice
          </span>
        </label>
      )}
      {searchDescription !== null && (
        <p className={`text-xs text-slate-500 ${showLabel ? 'mb-2' : 'mb-0'}`}>
          {searchDescription
            ?? `Search by ODS code or postcode from ${practiceCount ? `${practiceCount.toLocaleString()} ` : ''}NHS practices`}
        </p>
      )}

      {/* Search input */}
      <div className="relative">
        <Search
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          ref={inputRef}
          type="text"
          aria-label={inputLabel}
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => query.length >= 2 && results.length > 0 && setIsOpen(true)}
          placeholder={placeholder}
          className="w-full pl-9 pr-9 py-2 border border-slate-300 rounded-lg bg-white text-sm text-slate-900
                     focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500
                     placeholder:text-slate-400"
        />
        {isSearching && (
          <Loader2
            size={16}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 animate-spin"
          />
        )}
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={handleClear}
            className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 ${
              isSearching ? 'right-9' : 'right-3'
            }`}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Results dropdown */}
      {isOpen && results.length > 0 && (
        <div
          ref={dropdownRef}
          className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-64 overflow-y-auto"
        >
          {results.map((practice, index) => (
            <button
              key={practice.odsCode}
              type="button"
              onClick={() => handleSelect(practice)}
              className={`w-full px-3 py-2 text-left flex items-center gap-3 hover:bg-emerald-50 transition-colors ${
                index === highlightedIndex ? 'bg-emerald-50' : ''
              }`}
            >
              <div className="flex-1 min-w-0">
                {(practice.practiceName || practice.gpName) && (
                  <p className="truncate text-sm font-semibold text-slate-800 mb-0.5">
                    {practice.practiceName || practice.gpName}
                  </p>
                )}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-sm font-medium text-emerald-700">
                    {practice.odsCode}
                  </span>
                  {(practice.postcode || practice.area) && (
                    <span className="flex items-center gap-1 text-xs text-slate-500">
                      <MapPin size={12} className="shrink-0" />
                      {practice.postcode || practice.area}
                    </span>
                  )}
                </div>
              </div>
              {typeof practice.population === 'number' && (
                <div className="flex items-center gap-1 text-xs text-slate-600">
                  <Users size={12} />
                  {practice.population.toLocaleString()}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {/* No results message */}
      {!isSearching && query.length >= 2 && results.length === 0 && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-center text-sm text-slate-500">
          {searchFailed
            ? `The list of ${what} could not be loaded. Check your connection and try again.`
            : `No ${what} found matching "${query}"`}
        </div>
      )}

      {/* Help text */}
      {helperText && (
        <p className="mt-1 text-xs text-slate-400">
          {helperText}
        </p>
      )}
    </div>
  );
};

export default PracticeLookup;
