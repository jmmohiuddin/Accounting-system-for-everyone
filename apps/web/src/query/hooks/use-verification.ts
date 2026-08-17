import { useQuery } from '@tanstack/react-query';
import * as verificationApi from '@/api/endpoints/verification.js';

/**
 * Queued for `query/keys.ts` in the shared-file batch (see the UI-B handoff
 * note) rather than added inline, because five UI workstreams are editing
 * that file at once. The literal is the one that will move there.
 */
const verificationReportKey = ['verification', 'report'] as const;

/**
 * "Are my books OK?" (FR-193).
 *
 * `staleTime: 0` and no background refetch: this report is an answer about
 * a moment, stamped with `generatedAt`, and a cached one shown after the
 * user recorded something would answer a question they did not ask. Asking
 * again is an explicit act — the page gives them a button for it.
 */
export function useVerificationReport() {
  return useQuery({
    queryKey: verificationReportKey,
    queryFn: () => verificationApi.getVerificationReport(),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}
