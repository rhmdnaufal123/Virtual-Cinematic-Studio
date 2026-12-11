/** Pure helpers for imported model animation clips (shared by the engine view and tests). */

/** Clip name stored in the project → track name in the loaded container (older projects stored "Animation N"). */
export function resolveClip(clip: string | null, names: string[]): string | null {
  if (!clip) return null;
  if (names.includes(clip)) return clip;
  const m = /^Animation (\d+)$/.exec(clip);
  if (m && names.includes(`animation_${Number(m[1]) - 1}`)) return `animation_${Number(m[1]) - 1}`;
  return null;
}

/** Clip time for a timeline / wall-clock time: speed, offset, loop or hold at the end. */
export function clipTime(t: number, duration: number, speed: number, offset: number, loop: boolean): number {
  const x = t * speed + offset;
  if (duration <= 0) return 0;
  if (loop) return ((x % duration) + duration) % duration;
  return Math.max(0, Math.min(duration, x));
}
