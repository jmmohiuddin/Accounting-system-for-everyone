import type {
  EntryBalanceExplanationDto,
  EntryExplanationDto,
  EntryLineExplanationDto,
  EntryPartyDto,
  ExplainedSentenceDto,
} from '@nfos/shared';
import type {
  EntryBalanceExplanation,
  EntryExplanation,
  EntryLineExplanation,
  EntryParty,
  ExplainedSentence,
} from '../services/entry-explanation/types.js';
import { toIsoString, toMoneyString } from './common.js';

export type {
  EntryBalanceExplanationDto,
  EntryExplanationDto,
  EntryLineExplanationDto,
  EntryPartyDto,
  ExplainedSentenceDto,
};

/**
 * The figure leaves as a fixed 2-decimal string like every other money
 * field on this API (Architecture §31) and the sentence leaves with its
 * `{amount}` placeholder intact. The server has already decided the
 * words and the number; the client's only remaining job is to decide how
 * ৳ and the separators look (rule A6).
 */
function toExplainedSentenceDto(sentence: ExplainedSentence): ExplainedSentenceDto {
  return {
    text: sentence.text,
    // Not `toMoneyString`: a sentence with no figure must serialise as
    // null, and toMoneyString turns null into "0.00" — which would put a
    // zero into a sentence that never had one.
    amount: sentence.amount === null ? null : sentence.amount.toFixed(2),
  };
}

function toEntryLineExplanationDto(line: EntryLineExplanation): EntryLineExplanationDto {
  return {
    lineId: line.lineId,
    accountId: line.accountId,
    accountName: line.accountName,
    moneyAccountId: line.moneyAccountId,
    direction: line.direction,
    amount: toMoneyString(line.amount),
    sentence: toExplainedSentenceDto(line.sentence),
  };
}

function toEntryBalanceExplanationDto(
  balance: EntryBalanceExplanation,
): EntryBalanceExplanationDto {
  return {
    scope: balance.scope,
    moneyAccountId: balance.moneyAccountId,
    accountId: balance.accountId,
    name: balance.name,
    balance: toMoneyString(balance.balance),
    sentence: toExplainedSentenceDto(balance.sentence),
  };
}

function toEntryPartyDto(party: EntryParty): EntryPartyDto {
  return { kind: party.kind, id: party.id, name: party.name };
}

export function toEntryExplanationDto(explanation: EntryExplanation): EntryExplanationDto {
  return {
    entryId: explanation.entryId,
    referenceNumber: explanation.referenceNumber,
    entryType: explanation.entryType,
    date: toIsoString(explanation.date),
    headline: toExplainedSentenceDto(explanation.headline),
    moneyLocationName: explanation.moneyLocationName,
    categoryName: explanation.categoryName,
    party: explanation.party ? toEntryPartyDto(explanation.party) : null,
    notes: explanation.notes,
    balances: explanation.balances.map(toEntryBalanceExplanationDto),
    lines: explanation.lines.map(toEntryLineExplanationDto),
  };
}
