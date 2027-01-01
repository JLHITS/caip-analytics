export default function SelectionActions({ count, select, clear, allSelected, disabled, label }) {
  return (
    <div className="rm-selection" role="group" aria-label={label}>
      <strong aria-live="polite">{count} selected</strong>
      <button type="button" className="rm-reset" disabled={disabled || allSelected} onClick={select}>Select all</button>
      <button type="button" className="rm-reset" disabled={disabled || !count} onClick={clear}>Deselect all</button>
    </div>
  );
}
