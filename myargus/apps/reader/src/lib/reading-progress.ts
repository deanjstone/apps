// Where to reopen an article, from its saved percent.
//
// Progress is saved as a percent of the article body (see useReadingProgress):
// the percent of the body that has passed above the bottom of the viewport.
// Restoring inverts that mapping, so the two stay in sync. A finished article
// (95% or more, the same threshold that sets read_at when saving) reopens at
// the top instead of at the end.

export const FINISHED_PROGRESS_PERCENT = 95

export type ProgressDimensions = {
  scrollHeight: number
  innerHeight: number
  offsetTop: number
}

export function isFinishedProgress(progressPercent: number | null | undefined): boolean {
  return typeof progressPercent === 'number' && Number.isFinite(progressPercent) && progressPercent >= FINISHED_PROGRESS_PERCENT
}

export function scrollPercentForPosition(
  { scrollY, ...dimensions }: ProgressDimensions & { scrollY: number },
): number {
  const { scrollHeight, innerHeight, offsetTop } = dimensions
  if (!(scrollHeight > 0)) return 0
  const percent = ((scrollY + innerHeight - offsetTop) / scrollHeight) * 100
  return Math.min(100, Math.max(0, percent))
}

export function targetScrollYForProgress(
  progressPercent: number | null | undefined,
  { scrollHeight, innerHeight, offsetTop }: ProgressDimensions,
): number {
  if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent) || progressPercent <= 0) return 0
  if (isFinishedProgress(progressPercent)) return 0
  if (!(scrollHeight > 0)) return 0
  return Math.max(0, offsetTop + (progressPercent / 100) * scrollHeight - innerHeight)
}
