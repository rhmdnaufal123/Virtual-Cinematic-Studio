/**
 * Dusk and night sky calibration for PlayCanvas's dynamic sky effect at this project's photometric
 * scale (1 engine unit = LUX_PER_UNIT lux, so a sky radiance of 1 unit ≈ 16 000 cd/m²).
 *
 * The effect cross-fades its daylight model (Preetham) to a flat night colour over sun +2° … −8°.
 * Two things made evenings look wrong:
 * - Preetham has no ozone absorption, so with the sun 1.5°–7° below the horizon its sky is a neutral
 *   grey instead of the deep blue of the "blue hour", and it stays too bright past −5°.
 * - The effect's night defaults (night glow, cloud night light, stars, moon, dusk glow) are in its
 *   own units. Here they made night clouds ~2000× brighter than the sky around them, so a night sky
 *   with any cloud cover read as flat grey and lit the whole scene.
 *
 * So: the daylight model fades out over sun 0° … −4°, the night colour (a deep blue) is raised to a
 * twilight zenith luminance that follows measured clear-sky values, then settles on the night glow
 * (city sky glow, NIGHT_SKY_LUX) around −9°; clouds, stars and the moon are set relative to that glow.
 */

/** Full-moon illuminance (lux) and the night sky's ambient (urban sky glow), lux. */
export const MOON_LUX = 0.3;
export const NIGHT_SKY_LUX = 2;

/** The effect's night colour brightness for the night glow (its default 0.052 is a ~1800 lux sky). */
export const NIGHT_BRIGHTNESS = 0.052 * (NIGHT_SKY_LUX / 1800);
/** Zenith luminance of the night colour per unit of brightness: luma of (0.114, 0.247, 0.408) × the 0.4 zenith gradient. */
const ZENITH_PER_BRIGHTNESS = (0.2126 * 0.114 + 0.7152 * 0.247 + 0.0722 * 0.408) * 0.4;
/** Zenith luminance (engine units) of the night glow. */
export const NIGHT_ZENITH = NIGHT_BRIGHTNESS * ZENITH_PER_BRIGHTNESS;
/** Daytime ratio of horizontal sky illuminance (lux) to zenith luminance (units) in this sky model. */
const LUX_PER_ZENITH = 88000;

/** The effect's own day → night cross-fade weight (0 day … 1 night). */
export function effectNightBlend(elevation: number) {
  return Math.min(1, Math.max(0, (2 - elevation) / 10));
}

/**
 * Twilight zenith luminance (engine units) with the sun below the horizon, from measured clear-sky
 * values: ~100 cd/m² at −2°, ~15 at −4°, ~2 at −6°, ~0.3 at −8° (≈ ×7 per 2°). Ramps up from 0 at the
 * horizon to the −2° value, where the daylight model hands over.
 */
export function twilightZenith(elevation: number) {
  if (elevation >= 0) return 0;
  const at = (e: number) => 1e-3 * Math.pow(10, (e + 4) / 2.3);
  return elevation > -2 ? at(-2) * (-elevation / 2) : at(elevation);
}

/** Weight of the daylight sky model: 1 with the sun up, fading to 0 at −4° (it turns grey below). */
export function dayFade(elevation: number) {
  const x = Math.min(1, Math.max(0, (elevation + 4) / 4));
  return x * x * (3 - 2 * x);
}

/** Night colour brightness for the effect: the twilight blue while it is brighter than the night glow. */
export function nightBrightnessAt(elevation: number) {
  const nb = effectNightBlend(elevation);
  if (nb <= 0) return NIGHT_BRIGHTNESS;
  return Math.max(NIGHT_BRIGHTNESS, twilightZenith(elevation) / (nb * ZENITH_PER_BRIGHTNESS));
}

/** Night-sky settings for the dynamic sky effect at a sun elevation (see the file comment). */
export function nightSkyValues(elevation: number, moonIntensity: number) {
  const nightBrightness = nightBrightnessAt(elevation);
  return {
    moonIntensity,
    nightBrightness,
    /** directional light on clouds once the sun is down: with the ambient term, clouds read a little above the sky (they reflect the city glow) */
    cloudNightBrightness: nightBrightness * 1.2,
    /** stars: small, sparse points well above the night glow (the default size/density read as snow) */
    starBrightness: NIGHT_BRIGHTNESS * 20,
    starSize: 0.25,
    starDensity: 0.4,
    /** moon disc: ~2000× the night glow (real ratio is larger still; it clips to white either way) */
    moonGlow: NIGHT_BRIGHTNESS * 2000,
    /** orange glow towards the set sun during dusk, of the order of the twilight sky */
    twilightGlow: 0.002
  };
}

/**
 * Sky illuminance (lux) on a horizontal surface from the sky dome, sun excluded: daylight scales with
 * the sun height; below the horizon it follows the rendered twilight sky down to the night glow. A
 * short blend above the horizon keeps sunset continuous.
 */
export function skyIlluminance(sunLux: number, skyBrightness: number, elevation: number): number {
  const sunUp = Math.max(0, Math.sin((elevation * Math.PI) / 180));
  const dusk = LUX_PER_ZENITH * twilightZenith(Math.min(elevation, -2)) * Math.min(1, Math.max(0, 1 - elevation / 3));
  return (sunLux * 0.12 * sunUp + dusk) * skyBrightness + NIGHT_SKY_LUX;
}
