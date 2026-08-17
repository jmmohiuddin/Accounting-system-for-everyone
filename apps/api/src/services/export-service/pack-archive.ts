import { Readable } from 'node:stream';
import { ZipArchive } from 'archiver';
import Papa from 'papaparse';
import { periodWords } from './csv-table.js';
import type { AccountantPack, AccountantPackManifest, PackDocument, PackMember } from './types.js';

/**
 * The Accountant Pack as ONE file (FR-203, "one download").
 *
 * ── Why this exists, and why it changes nothing above it ───────────────
 *
 * A `PackDocument` is `{ filename, headers, rows }` and stops there on
 * purpose (see `types.ts`) — the assembler decides WHAT is in a pack, and
 * a packaging step decides what shape it arrives in. This module is that
 * packaging step and nothing else: it reads the pack the assembler already
 * produced and writes each document into a zip under the `filename` the
 * assembler already gave it. If a change to the pack's CONTENTS ever felt
 * necessary here, it would belong in `accountant-pack.ts` instead.
 *
 * It computes nothing. Every byte written below is a string that already
 * existed in the pack — the only transformation applied is CSV escaping,
 * and that is `papaparse`'s, not ours.
 *
 * ── Why a zip rather than one combined sheet ───────────────────────────
 *
 * The client used to flatten the whole pack into one rectangular CSV with
 * a `Document` column. That was genuinely usable and needed no dependency,
 * but an accountant asks for `balance-sheet.csv`, not row 412 of a
 * combined sheet — and ten separate browser saves is not "one download";
 * Chrome blocks on the third.
 *
 * ── Why the manifest is not the only place the caveats live ────────────
 *
 * A zip is opened one file at a time. `general-ledger.csv` read on its own
 * carries none of what `manifest.csv` says about it — and what it says is
 * that accounts with no history in the period are not listed at all, which
 * is the difference between a correct reading and a wrong one. So every
 * caveat travels three ways: in `manifest.csv` as the assembler wrote it,
 * summarised in `READ-ME-FIRST.txt`, and in a `.caveats.txt` sitting
 * directly beside the file it is about.
 *
 * Those notes are COPIES of manifest strings, never re-derivations. This
 * module says nothing about a figure that the service owning it has not
 * already said — which is also why the aging carries no note any more.
 * The due-tracking services now take an as-at date, so the figures really
 * are dated at the period end and there is nothing left to warn about; a
 * warning kept alive past the thing it warned about only trains the reader
 * to skip the section the real ones live in.
 */

/** What the browser is told the body is. */
export const ARCHIVE_CONTENT_TYPE = 'application/zip';

/** The prose entry a reader meets first — named so it sorts above every
 * `*.csv` in any file browser, which `manifest.csv` alphabetically does
 * not. The manifest itself is still a first-class member of the archive
 * under the name the manifest's own `File` column claims for it; renaming
 * it to sort first would make the pack disagree with itself. */
const README_ENTRY = 'READ-ME-FIRST.txt';

/** One thing to be written into the archive. Text entries are built here
 * from manifest strings; CSV entries are the assembler's documents,
 * untouched. */
export type PackArchiveEntry =
  | { name: string; kind: 'csv'; document: PackDocument }
  | { name: string; kind: 'text'; text: string };

/** `accountant-pack-2026-09-01-to-2026-09-30.zip` — named from the PACK's
 * own period rather than from whatever the caller asked for, so a file can
 * never be named for a period it does not contain. */
export function archiveFilename(manifest: AccountantPackManifest): string {
  const from = isoDay(manifest.periodStart);
  const to = isoDay(manifest.periodEnd);
  return `accountant-pack-${from}-to-${to}.zip`;
}

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** `ar-aging.csv` → `ar-aging.caveats.txt`, so the note sorts directly
 * beside the file it is about in any listing. */
function caveatEntryName(filename: string): string {
  return `${filename.replace(/\.csv$/, '')}.caveats.txt`;
}

/**
 * The archive's contents, as a list — separated from the writing so that
 * "what goes in" is a value a test can hold, and so the writer below has
 * no decisions of its own left to make.
 *
 * A document's caveats come from the MANIFEST MEMBER, not the document: a
 * `PackDocument` carries figures and a `PackMember` carries the pack's
 * account of it, and joining them here rather than pushing caveats down
 * into the documents is what keeps the CSV content identical to what it
 * has always been.
 */
export function packArchiveEntries(pack: AccountantPack): PackArchiveEntry[] {
  const memberByFilename = new Map<string, PackMember>(
    pack.manifest.members
      .filter((member): member is PackMember & { filename: string } => member.filename !== null)
      .map((member) => [member.filename, member]),
  );

  const entries: PackArchiveEntry[] = [
    { name: README_ENTRY, kind: 'text', text: readMeText(pack) },
  ];

  for (const document of pack.documents) {
    entries.push({ name: document.filename, kind: 'csv', document });

    const member = memberByFilename.get(document.filename);
    if (member && member.caveats.length > 0) {
      entries.push({
        name: caveatEntryName(document.filename),
        kind: 'text',
        text: caveatsText(document, member),
      });
    }
  }

  return entries;
}

/**
 * Writes the pack into a zip and returns the stream as it is being
 * written, rather than a finished Buffer.
 *
 * Two reasons, and the second is the operational one. A pack for a long
 * period is dominated by the general ledger, which is one row per posting;
 * buffering the archive would mean holding the pack's rows, every
 * document's serialized CSV, AND the compressed result at once, on a box
 * with 1GB of RAM. Streaming holds the rows (which the assembler already
 * built) and a compression window, and nothing else — each document's CSV
 * is generated a few hundred rows at a time as the zip pulls on it, and
 * backpressure from the socket reaches all the way back to that generator.
 *
 * The caller must not have sent a `Content-Length`: the compressed size is
 * not known until the last byte is written.
 */
export function streamPackArchive(pack: AccountantPack): Readable {
  const archive = new ZipArchive({ zlib: { level: 9 } });

  for (const entry of packArchiveEntries(pack)) {
    // Every entry is stamped with the pack's OWN generation time, not with
    // `new Date()` at the moment it happens to be written. Two packs built
    // from the same books at the same instant should be the same archive.
    const options = { name: entry.name, date: pack.manifest.generatedAt };
    if (entry.kind === 'csv') {
      archive.append(Readable.from(csvChunks(entry.document)), options);
    } else {
      archive.append(entry.text, options);
    }
  }

  // Deliberately not awaited. `finalize()` resolves only once the whole
  // archive has been written, which cannot happen until something is
  // reading the stream — awaiting it here would deadlock against the
  // caller that has not been handed the stream yet.
  void archive.finalize();

  return archive;
}

/** How many rows are serialized per chunk. Large enough that the per-call
 * cost of `unparse` is amortised, small enough that a 200k-row ledger is
 * never one string in memory. */
const CSV_CHUNK_ROWS = 250;

/**
 * A document as CSV, a few hundred rows at a time.
 *
 * `papaparse` does the escaping — the API already depends on it for
 * reading CSVs, and a second hand-rolled escaper is exactly how a quoted
 * comma eventually lands in the wrong column of a financial file. CRLF
 * line endings, matching the writer the web side uses, so the two ways of
 * getting the same document produce the same bytes.
 */
function* csvChunks(document: PackDocument): Generator<string> {
  yield `${unparse([document.headers])}\r\n`;

  for (let index = 0; index < document.rows.length; index += CSV_CHUNK_ROWS) {
    yield `${unparse(document.rows.slice(index, index + CSV_CHUNK_ROWS))}\r\n`;
  }
}

function unparse(rows: string[][]): string {
  return Papa.unparse(rows, { newline: '\r\n' });
}

// ── The prose entries ──────────────────────────────────────────────────
//
// Both are assembled from manifest strings and nothing else. Where a
// sentence below looks like it is making a claim, the claim is the
// assembler's — this file only decides where it is written.

function heading(title: string): string {
  return `${title}\n${'-'.repeat(title.length)}`;
}

function indent(text: string, by = '    '): string {
  return text
    .split('\n')
    .map((line) => `${by}${line}`)
    .join('\n');
}

function readMeText(pack: AccountantPack): string {
  const { manifest } = pack;
  const included = manifest.members.filter((member) => member.status === 'INCLUDED');
  const absent = manifest.members.filter((member) => member.status === 'ABSENT');
  const unavailable = manifest.members.filter((member) => member.status === 'UNAVAILABLE');
  const caveated = manifest.members.filter((member) => member.caveats.length > 0);

  const sections: string[] = [
    'NIMIKH BOOKS — ACCOUNTANT PACK',
    '==============================',
    '',
    `Period:    ${periodWords(manifest.periodStart, manifest.periodEnd)}`,
    `Basis:     ${manifest.basis}`,
    `Produced:  ${manifest.generatedAt.toISOString()}`,
    `Status:    ${manifest.complete ? 'COMPLETE' : 'INCOMPLETE'}`,
    '',
    manifest.completenessStatement,
    '',
    manifest.basisNote,
    '',
    heading('WHAT IS IN THIS ARCHIVE'),
    '',
  ];

  sections.push(`${README_ENTRY}\n${indent('This note.')}`);
  for (const member of included) {
    sections.push(`${member.filename}\n${indent(`${member.title} — ${member.coverage ?? ''}`)}`);
  }
  sections.push('');
  sections.push(
    'manifest.csv is the same account of this pack in a form a spreadsheet can read. It is the ' +
      'authority — this note is a summary of it.',
  );
  sections.push('');

  // The clause FR-203 is actually about. A pack that shipped eight of nine
  // members and said nothing would, from the outside, look exactly like a
  // business with nothing to report in the ninth.
  if (absent.length > 0) {
    sections.push(heading('WHAT IS DELIBERATELY NOT IN THIS ARCHIVE'));
    sections.push('');
    sections.push(
      'Each of these is NAMED rather than shipped empty. An empty schedule is not a neutral ' +
        'placeholder: it asserts that there is nothing to report, which is a claim about the ' +
        'business rather than about the software.',
    );
    sections.push('');
    for (const member of absent) {
      sections.push(`${member.title}\n${indent(member.reason ?? '')}`);
    }
    sections.push('');
  }

  if (unavailable.length > 0) {
    sections.push(heading('WHAT COULD NOT BE PRODUCED'));
    sections.push('');
    sections.push(
      'These are FAULTS, not limitations of this build. Treat this pack as incomplete until ' +
        'they are resolved.',
    );
    sections.push('');
    for (const member of unavailable) {
      sections.push(`${member.title}\n${indent(member.reason ?? '')}`);
    }
    sections.push('');
  }

  if (caveated.length > 0) {
    sections.push(heading('READ THESE BEFORE YOU READ THE FIGURES'));
    sections.push('');
    for (const member of caveated) {
      const notes = member.caveats.map((caveat) => indent(caveat)).join('\n\n');
      sections.push(`${member.filename} — ${member.title}\n${notes}`);
    }
    sections.push('');
    sections.push(
      'Each of these also travels beside the file it is about, as <name>.caveats.txt, because a ' +
        'file opened on its own carries none of what this note says about it.',
    );
    sections.push('');
  }

  if (manifest.tieOuts.length > 0) {
    sections.push(heading('WHAT THE STATEMENTS ASSERT ABOUT EACH OTHER'));
    sections.push('');
    for (const tieOut of manifest.tieOuts) {
      const verdict = tieOut.agrees ? 'AGREES' : 'DOES NOT AGREE';
      sections.push(`${verdict} — ${tieOut.label}\n${indent(tieOut.verdict)}`);
    }
    sections.push('');
  }

  sections.push(
    'Every figure in this pack is the one the report it came from already produced. Nothing was ' +
      'recomputed to assemble this archive.',
  );

  return `${sections.join('\n')}\n`;
}

function caveatsText(document: PackDocument, member: PackMember): string {
  const notes = member.caveats.map((caveat) => `  - ${caveat}`).join('\n\n');
  return (
    `${member.title}\n` +
    `${document.filename}\n` +
    `Covers: ${document.coverage}\n` +
    '\n' +
    `${heading(`READ THIS BEFORE YOU READ ${document.filename}`)}\n` +
    '\n' +
    `${notes}\n` +
    '\n' +
    'This is a copy of what manifest.csv says about this document. It sits here because a file ' +
    'opened on its own carries none of what the manifest says about it.\n'
  );
}
