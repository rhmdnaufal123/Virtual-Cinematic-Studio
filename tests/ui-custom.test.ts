import { beforeEach, describe, expect, it, vi } from 'vitest';

// The presentation override lives in layoutMode (which reads the window); a small in-memory stand-in
// keeps these tests about the customisation store itself.
const pres = vi.hoisted(() => ({ value: 'auto' as 'auto' | 'desktop' | 'tablet' | 'phone' }));
vi.mock('@/ui/adaptive/layoutMode', () => ({
  layoutOverride: () => pres.value,
  setLayoutOverride: (v: typeof pres.value) => {
    pres.value = v;
  }
}));

import { applyUiCustom, bindDensity, cyclePresentation, DEFAULT_UI_CUSTOM, sanitizeUiCustom, shade, useUiCustom } from '@/ui/adaptive/uiCustom';

/** Minimal element with a style map, enough for applyUiCustom. */
function fakeRoot() {
  const props = new Map<string, string>();
  return {
    props,
    dataset: {} as Record<string, string>,
    style: { setProperty: (k: string, v: string) => props.set(k, v), removeProperty: (k: string) => props.delete(k) }
  };
}

let density: 'auto' | 'touch' | 'compact' = 'auto';
bindDensity({ get: () => density, set: (d) => (density = d) });

beforeEach(() => {
  pres.value = 'auto';
  density = 'auto';
  useUiCustom.setState({ custom: structuredClone(DEFAULT_UI_CUSTOM), presets: [] });
});

describe('sanitizeUiCustom', () => {
  it('returns the defaults for junk', () => {
    expect(sanitizeUiCustom(null)).toEqual(DEFAULT_UI_CUSTOM);
    expect(sanitizeUiCustom('x')).toEqual(DEFAULT_UI_CUSTOM);
  });
  it('clamps scale and panel widths, validates theme, accent and groups', () => {
    const c = sanitizeUiCustom({ theme: 'neon', accent: 'red', scale: 9, leftW: 10, rightW: 5000, hiddenGroups: ['keys', 'bogus', 'keys'], cameraBar: false, mirror: 'yes' });
    expect(c.theme).toBe('studio');
    expect(c.accent).toBe(DEFAULT_UI_CUSTOM.accent);
    expect(c.scale).toBe(1.3);
    expect(c.leftW).toBe(220);
    expect(c.rightW).toBe(600);
    expect(c.hiddenGroups).toEqual(['keys']);
    expect(c.cameraBar).toBe(false);
    expect(c.mirror).toBe(false);
    expect(sanitizeUiCustom({ scale: 0.1, accent: '#22D3EE', theme: 'slate' })).toMatchObject({ scale: 0.85, accent: '#22d3ee', theme: 'slate' });
  });
});

describe('theme application', () => {
  it('shade darkens a colour', () => {
    expect(shade('#ffffff', 0.5)).toBe('#808080');
    expect(shade('#000000', 0.5)).toBe('#000000');
  });
  it('writes the CSS variables the Tailwind colours read, and clears them for the studio defaults', () => {
    const root = fakeRoot();
    applyUiCustom(sanitizeUiCustom({ theme: 'midnight', accent: '#22d3ee', scale: 1.15 }), root as unknown as HTMLElement);
    expect(root.props.get('--color-ink-950')).toMatch(/^#/);
    expect(root.props.get('--color-accent')).toBe('#22d3ee');
    expect(root.props.get('--color-accent-600')).toBe(shade('#22d3ee', 0.12));
    expect(root.props.get('--ui-scale')).toBe('1.15');
    expect(root.dataset.theme).toBe('midnight');
    applyUiCustom(DEFAULT_UI_CUSTOM, root as unknown as HTMLElement);
    expect(root.props.has('--color-ink-950')).toBe(false);
    expect(root.props.has('--color-accent')).toBe(false);
    expect(root.props.get('--ui-scale')).toBe('1');
  });
});

describe('UI customisation store', () => {
  it('toggles camera-bar groups', () => {
    const s = useUiCustom.getState();
    s.toggleGroup('keys', false);
    s.toggleGroup('status', false);
    s.toggleGroup('keys', true);
    expect(useUiCustom.getState().custom.hiddenGroups).toEqual(['status']);
  });
  it('presets keep the customisation, presentation and density; saving the same name replaces it', () => {
    const s = useUiCustom.getState();
    s.set({ theme: 'slate', scale: 1.2 });
    pres.value = 'tablet';
    density = 'touch';
    const p = s.savePreset('Grading')!;
    expect(p).toMatchObject({ name: 'Grading', presentation: 'tablet', density: 'touch' });
    s.set({ scale: 0.9 });
    s.savePreset('grading');
    expect(useUiCustom.getState().presets).toHaveLength(1);
    expect(useUiCustom.getState().presets[0].custom.scale).toBe(0.9);
    expect(s.savePreset('   ')).toBeNull();

    s.reset();
    pres.value = 'auto';
    density = 'auto';
    s.applyPreset(p.id);
    expect(useUiCustom.getState().custom).toMatchObject({ theme: 'slate', scale: 0.9 });
    expect(pres.value).toBe('tablet');
    expect(density).toBe('touch');
    s.deletePreset(p.id);
    expect(useUiCustom.getState().presets).toHaveLength(0);
  });
  it('export → import round trip; import merges presets by name and rejects other files', () => {
    const s = useUiCustom.getState();
    s.set({ theme: 'midnight', mirror: true, hiddenGroups: ['reset'] });
    pres.value = 'phone';
    density = 'compact';
    s.savePreset('Phone grading');
    const json = s.exportJson();

    useUiCustom.setState({ custom: structuredClone(DEFAULT_UI_CUSTOM), presets: [] });
    s.savePreset('Phone grading'); // same name already here: replaced, not duplicated
    pres.value = 'auto';
    density = 'auto';
    expect(s.importJson(json)).toEqual({ presets: 1 });
    const st = useUiCustom.getState();
    expect(st.custom).toMatchObject({ theme: 'midnight', mirror: true, hiddenGroups: ['reset'] });
    expect(st.presets).toHaveLength(1);
    expect(st.presets[0].custom.theme).toBe('midnight');
    expect(pres.value).toBe('phone');
    expect(density).toBe('compact');

    expect(() => s.importJson('nope')).toThrow(/JSON/);
    expect(() => s.importJson('{"kind":"other"}')).toThrow(/UI file/);
  });
  it('the shortcut cycles Auto → Desktop → Tablet → Phone → Auto', () => {
    expect([cyclePresentation(), cyclePresentation(), cyclePresentation(), cyclePresentation()]).toEqual(['desktop', 'tablet', 'phone', 'auto']);
  });
});
