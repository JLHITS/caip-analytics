import React, { useState } from 'react';
import { Info } from 'lucide-react';

/**
 * Compact strip of NHS England publication notes for the figures on screen.
 * Kept deliberately small — one short paragraph per note, with any longer
 * explanation behind a "More" toggle — so it informs without getting in the way.
 */
const NhsDataNotes = ({ notes, className = '' }) => {
  const [expanded, setExpanded] = useState(() => new Set());
  if (!notes || notes.length === 0) return null;

  const toggle = (id) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <section
      aria-label="NHS England data notes"
      data-testid="nhs-data-notes"
      className={`rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 ${className}`}
    >
      <ul className="space-y-1">
        {notes.map((note) => {
          const isExpanded = expanded.has(note.id);
          return (
            <li key={note.id} className="flex items-start gap-2">
              <Info size={14} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
              <p className="min-w-0">
                <span className="font-semibold">{note.title}.</span>{' '}
                {note.summary}
                {note.detail && isExpanded && <> {note.detail}</>}
                {note.detail && (
                  <>
                    {' '}
                    <button
                      type="button"
                      onClick={() => toggle(note.id)}
                      aria-expanded={isExpanded}
                      className="font-medium text-amber-700 underline decoration-dotted underline-offset-2 hover:text-amber-900"
                    >
                      {isExpanded ? 'Less' : 'More'}
                    </button>
                  </>
                )}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default NhsDataNotes;
