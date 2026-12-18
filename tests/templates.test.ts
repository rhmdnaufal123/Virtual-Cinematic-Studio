import { describe, expect, it } from 'vitest';
import { PROJECT_TEMPLATES } from '@/project/Templates';
import { CAMERA_DATABASE } from '@/camera/CameraDatabase';
import { LENS_DATABASE } from '@/camera/LensDatabase';
import { PROPS } from '@/engine/PropLibrary';
import { FIXTURES } from '@/lighting/Fixtures';
import { CHARACTER_PRESETS } from '@/characters/CharacterLibrary';
import { ENVIRONMENTS } from '@/environments/EnvironmentLibrary';
import { LIGHTING_TEMPLATES } from '@/lighting/LightingTemplates';

describe('project templates', () => {
  for (const t of PROJECT_TEMPLATES) {
    it(`${t.id} references only existing library ids`, () => {
      const p = t.build();
      expect(p.scenes.length).toBe(1);
      const s = p.scenes[0];
      expect(ENVIRONMENTS.some((e) => e.id === s.environment.presetId)).toBe(true);
      expect(s.activeCameraId).toBeTruthy();
      for (const o of Object.values(s.objects)) {
        if (o.kind === 'camera') {
          expect(CAMERA_DATABASE.some((c) => c.id === o.data.bodyId), o.data.bodyId).toBe(true);
          expect(LENS_DATABASE.some((l) => l.id === o.data.lensId), o.data.lensId).toBe(true);
        }
        if (o.kind === 'prop') expect(PROPS.some((x) => x.id === o.data.preset), o.data.preset).toBe(true);
        if (o.kind === 'light') expect(FIXTURES.some((x) => x.id === o.data.fixtureId), o.data.fixtureId).toBe(true);
        if (o.kind === 'character') expect(CHARACTER_PRESETS.some((x) => x.id === o.data.preset), o.data.preset).toBe(true);
      }
      for (const tr of s.timeline.tracks) expect(s.objects[tr.targetId], tr.targetId).toBeTruthy();
      for (const m of s.timeline.markers) if (m.cameraId) expect(s.objects[m.cameraId]?.kind).toBe('camera');
      expect(s.order.length).toBe(Object.keys(s.objects).length);
    });
  }
  it('lighting templates use existing fixtures', () => {
    for (const t of LIGHTING_TEMPLATES) for (const l of t.lights) expect(FIXTURES.some((f) => f.id === l.fixture), l.fixture).toBe(true);
  });
});
