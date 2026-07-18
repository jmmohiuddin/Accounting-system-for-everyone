import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input.js';
import { Button } from '@/components/ui/button.js';
import { Label } from '@/components/ui/label.js';
import { useJournalEntryByReference } from '@/query';

const REFERENCE_PATTERN = /^JE-\d{4}-\d{6}$/;

/**
 * Jump straight to one entry by its exact reference number
 * (`JE-YYYY-NNNNNN`) — the only exact-match lookup the backend exposes
 * (`GET /journal/by-reference/:referenceNumber`). Not a free-text search:
 * the ledger has no full-text search endpoint, so this deliberately
 * doesn't pretend to be one.
 */
export function JournalReferenceSearch() {
  const [input, setInput] = useState('');
  const [submitted, setSubmitted] = useState<string | undefined>(undefined);
  const navigate = useNavigate();
  const query = useJournalEntryByReference(submitted);

  useEffect(() => {
    if (query.data) {
      navigate(`/journal/${query.data.id}`);
    }
  }, [query.data, navigate]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = input.trim().toUpperCase();
    if (REFERENCE_PATTERN.test(trimmed)) {
      setSubmitted(trimmed);
    }
  }

  const invalidFormat =
    input.trim().length > 0 && !REFERENCE_PATTERN.test(input.trim().toUpperCase());

  return (
    <form onSubmit={handleSubmit} className="space-y-1.5">
      <Label htmlFor="journal-reference-search">Find by reference number</Label>
      <div className="flex gap-2">
        <Input
          id="journal-reference-search"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setSubmitted(undefined);
          }}
          placeholder="JE-2026-000001"
          className="max-w-xs"
        />
        <Button type="submit" variant="outline" size="icon" aria-label="Search">
          <Search className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      {invalidFormat && <p className="text-xs text-muted-foreground">Format: JE-YYYY-NNNNNN</p>}
      {submitted && query.isError && (
        <p className="text-xs text-destructive">No entry found with reference {submitted}.</p>
      )}
    </form>
  );
}
