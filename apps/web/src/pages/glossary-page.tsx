import { BookOpen, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/empty-state.js';
import { firstRunNotesForConcept } from '@/components/learning/first-run-content.js';
import {
  GLOSSARY_CATEGORIES,
  searchGlossary,
  type GlossaryEntry,
} from '@/components/learning/glossary-content.js';
import { useLearningContext } from '@/components/learning/learning-context.js';
import { useTermFigure } from '@/components/learning/term-figure.js';
import { useTermWording } from '@/components/learning/use-term-wording.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { cn } from '@/lib/utils';

/**
 * The glossary (FR-181, Document 8 §14).
 *
 * Searchable, and every entry pairs the plain wording with the accounting
 * wording — in **both** modes. That pairing is rule V-02, and it is the
 * reason this page exists at all: a reader who is never shown the real
 * vocabulary cannot learn it, and learning it is goal G-05. Simple mode
 * removes the jargon from the *interface* (V-01/V-01b); it does not remove
 * the reader's ability to look it up.
 *
 * Not a course. No progress, no ordering, no "lesson 3 of 12" — §14 is
 * explicit that a progress bar through a curriculum is the wrong shape for
 * this. It is a reference you arrive at with a question.
 *
 * Deep-linked from every term tooltip and every first-run explanation as
 * `/glossary?term=<key>`, which pre-fills the search so the reader lands on
 * what they tapped rather than at the top of a list of forty things.
 */
export function GlossaryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTerm = searchParams.get('term') ?? '';

  const [query, setQuery] = useState('');
  const effectiveQuery = query !== '' ? query : requestedTerm;

  const results = useMemo(() => {
    if (effectiveQuery === '') return searchGlossary('');
    // A `?term=` deep link carries a concept key, not words. Try it as a key
    // first so the tapped term lands exactly, and fall back to a text search
    // for anything typed into the box.
    const byKey = searchGlossary('').filter((entry) => entry.key === effectiveQuery);
    if (byKey.length > 0) return byKey;
    return searchGlossary(effectiveQuery);
  }, [effectiveQuery]);

  const grouped = useMemo(
    () =>
      GLOSSARY_CATEGORIES.map((category) => ({
        category,
        entries: results.filter((entry) => entry.category === category),
      })).filter((group) => group.entries.length > 0),
    [results],
  );

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Glossary</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Every word this product uses for your money, in both plain wording and the accounting
          wording, with your own figures where they apply. Search for whichever one you already
          know.
        </p>
      </div>

      <div className="max-w-md space-y-1.5">
        <Label htmlFor="glossary-search">Search</Label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="glossary-search"
            type="search"
            className="pl-9"
            placeholder="stock, receivable, overdue…"
            value={effectiveQuery}
            onChange={(event) => {
              setQuery(event.target.value);
              if (requestedTerm !== '') setSearchParams({}, { replace: true });
            }}
          />
        </div>
      </div>

      {grouped.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="Nothing matches that word"
          description="Try the plain wording instead of the accounting one, or the other way round — both are searchable, and so are the words this product deliberately avoids."
          actionLabel="Show everything"
          onAction={() => {
            setQuery('');
            setSearchParams({}, { replace: true });
          }}
        />
      ) : (
        <div className="space-y-8">
          {grouped.map((group) => (
            <section key={group.category} className="space-y-3">
              <h2 className="text-lg font-semibold text-foreground">{group.category}</h2>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {group.entries.map((entry) => (
                  <GlossaryCard key={entry.key} entry={entry} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function GlossaryCard({ entry }: { entry: GlossaryEntry }) {
  const term = useTermWording(entry.key);
  const figureState = useTermFigure(entry.figure, true);
  const { mode } = useLearningContext();
  const notes = firstRunNotesForConcept(entry.key);

  return (
    <article
      id={`glossary-${entry.key}`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div>
        <h3 className="text-sm font-semibold text-foreground">{term.label}</h3>
        {/* V-02 — both names, always, whichever mode the reader is in. */}
        <p className="text-xs text-muted-foreground" data-accounting-term>
          {mode === 'simple' ? 'Also called' : 'In plain words'}: {term.otherLabel}
        </p>
      </div>

      <p className="text-sm leading-relaxed text-foreground">{entry.explanation}</p>

      {figureState.status === 'loading' && (
        <div className="space-y-1" role="status" aria-label="Loading your figure">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-5 w-24" />
        </div>
      )}
      {figureState.status === 'error' && (
        <p className="text-xs text-muted-foreground">Your own figure could not be read just now.</p>
      )}
      {figureState.status === 'ready' && (
        <div className={cn('rounded-md bg-muted px-3 py-2')}>
          <p className="text-xs text-muted-foreground">{figureState.figure.label}</p>
          <p className="text-sm font-semibold tabular-nums text-foreground">
            {figureState.figure.value}
          </p>
        </div>
      )}

      {notes.length > 0 && (
        // FR-183: a first-run explanation is dismissible, and dismissing it
        // must not destroy it. This is where it stays findable.
        <div className="space-y-2 border-t border-border pt-3">
          {notes.map((note) => (
            <div key={note.key}>
              <p className="text-xs font-medium text-foreground">{note.title}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">{note.body}</p>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
