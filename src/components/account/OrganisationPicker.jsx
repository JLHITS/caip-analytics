import { useEffect, useId, useState } from 'react';
import { loadOrganisations, searchOrganisations } from '../../data/organisations.js';
import PracticeLookup from '../ui/PracticeLookup';
import { field, fieldLabel, quietButton } from './styles.js';

const TYPES = [
  { type: 'practice', label: 'GP practice' },
  { type: 'pcn', label: 'PCN' },
  { type: 'icb', label: 'ICB' },
  { type: 'other', label: 'Other NHS organisation' },
];

const asResult = (type) => ({ code, name, place }) => ({
  odsCode: code, practiceName: name, [type === 'practice' ? 'postcode' : 'area']: place,
});
const SEARCHED = {
  practice: {
    label: 'Your practice', what: 'practices', placeholder: 'Search by name, ODS code or postcode',
    search: async (query) => (await searchOrganisations('practice', query)).map(asResult('practice')),
  },
  pcn: {
    label: 'Your PCN', what: 'PCNs', placeholder: 'Search by name or ODS code',
    search: async (query) => (await searchOrganisations('pcn', query)).map(asResult('pcn')),
  },
};

function Search({ type, chosen, disabled, onChange }) {
  const { label, what, placeholder, search } = SEARCHED[type];
  return (
    <>
      <p className={`${fieldLabel} mt-4`}>{label}</p>
      {chosen.code ? (
        <div className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{chosen.name}</p>
            <p className="mt-0.5 text-xs text-slate-500">{chosen.code}</p>
          </div>
          <button type="button" className={quietButton} disabled={disabled} onClick={() => onChange({ type, code: '', name: '' })}>Change</button>
        </div>
      ) : (
        <div className="mt-1.5">
          <PracticeLookup
            onSelect={({ odsCode, practiceName }) => onChange({ type, code: odsCode, name: practiceName })}
            searchFn={search} what={what} inputLabel={label} placeholder={placeholder}
            showLabel={false} searchDescription={null} helperText={null}
          />
        </div>
      )}
    </>
  );
}

function IcbList({ id, chosen, disabled, onChange }) {
  const [icbs, setIcbs] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    loadOrganisations().then(({ icb }) => current && setIcbs(icb), () => current && setFailed(true));
    return () => { current = false; };
  }, []);

  return (
    <>
      <label htmlFor={id} className={`${fieldLabel} mt-4`}>Your ICB</label>
      <select id={id} value={icbs ? chosen.code : ''} disabled={disabled || !icbs} className={field(false)}
        onChange={(event) => onChange({ type: 'icb', code: event.target.value, name: icbs.find(({ code }) => code === event.target.value)?.name || '' })}>
        <option value="">{icbs || failed ? 'Choose your ICB' : 'Loading…'}</option>
        {icbs?.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
      </select>
      {failed && <p role="alert" className="mt-1.5 text-sm text-red-700">The list of ICBs could not be loaded. Check your connection and try again.</p>}
    </>
  );
}

/** Where someone works. `value` is `{ type, code, name }`, with an empty `type` to begin with. */
export default function OrganisationPicker({ value, disabled, onChange }) {
  const id = useId();
  return (
    <>
      <fieldset className="mt-4" disabled={disabled}>
        <legend className={fieldLabel}>Where do you work?</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {TYPES.map(({ type, label }) => (
            <label key={type} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium focus-within:ring-2 focus-within:ring-teal-200 ${
              value.type === type ? 'border-teal-600 bg-teal-50 text-teal-900' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
              <input type="radio" name={`${id}-type`} checked={value.type === type} className="shrink-0 accent-teal-700"
                onChange={() => onChange({ type, code: '', name: '' })} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {SEARCHED[value.type] && <Search key={value.type} type={value.type} chosen={value} disabled={disabled} onChange={onChange} />}
      {value.type === 'icb' && <IcbList id={`${id}-icb`} chosen={value} disabled={disabled} onChange={onChange} />}
      {value.type === 'other' && (
        <>
          <label htmlFor={`${id}-other`} className={`${fieldLabel} mt-4`}>Name of your organisation</label>
          <input id={`${id}-other`} autoComplete="organization" value={value.name} disabled={disabled} className={field(false)}
            onChange={(event) => onChange({ type: 'other', code: '', name: event.target.value })} />
        </>
      )}
    </>
  );
}
