/**
 * عقود B8 الاجتماعية النقية.
 *
 * لا I/O هنا: هذه القواعد مشتركة بين الـWorker والاختبارات وتبقى مستقلة عن D1.
 */

export const RECOMMENDATION_STATES = ['PENDING', 'ACCEPTED', 'REJECTED'] as const;
export type RecommendationState = (typeof RECOMMENDATION_STATES)[number];

export const RECOMMENDATION_INTENTS = ['WATCH_NOW', 'WATCH_LATER', 'ADD_TO_LIBRARY'] as const;
export type RecommendationIntent = (typeof RECOMMENDATION_INTENTS)[number];

export function isRecommendationState(value: unknown): value is RecommendationState {
  return (
    typeof value === 'string' &&
    (RECOMMENDATION_STATES as readonly string[]).includes(value)
  );
}

export function isRecommendationIntent(value: unknown): value is RecommendationIntent {
  return (
    typeof value === 'string' &&
    (RECOMMENDATION_INTENTS as readonly string[]).includes(value)
  );
}

export type SocialLinkInput =
  | { kind: 'work'; seriesRef: string }
  | { kind: 'recommendation'; seriesRef: string }
  | { kind: 'comment'; seriesRef: string; commentId: string }
  | { kind: 'reaction'; seriesRef: string; commentId: string };

export function socialLinkFor(input: SocialLinkInput): string {
  const series = encodeURIComponent(input.seriesRef);
  if (input.kind === 'work' || input.kind === 'recommendation') {
    return `vantara://series/${series}`;
  }

  return `vantara://series/${series}/comment/${encodeURIComponent(input.commentId)}`;
}
