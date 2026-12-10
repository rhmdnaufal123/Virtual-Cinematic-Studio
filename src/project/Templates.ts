import type { Keyframe, Marker, ProjectDoc, SceneDoc, SceneObject, Track, Transform, Vec3T } from './types';
import { createId, defaultEnvironment, newProject } from './defaults';
import { aimEuler, newCamera, newCharacter, newProp } from './Builders';
import { buildLightingTemplate, LIGHTING_TEMPLATES } from '@/lighting/LightingTemplates';
import { applyLook } from '@/rendering/Looks';
import { getEnvironment } from '@/environments/EnvironmentLibrary';

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  build: () => ProjectDoc;
}

function setEnvironment(scene: SceneDoc, presetId: string, over: Partial<SceneDoc['environment']['sky']> = {}, weather: Partial<SceneDoc['environment']['weather']> = {}) {
  const p = getEnvironment(presetId);
  const env = defaultEnvironment(presetId);
  env.sky = {
    ...env.sky,
    mode: p.sky.mode ?? 'dynamic',
    color: p.sky.color ?? env.sky.color,
    elevation: p.sky.elevation,
    azimuth: p.sky.azimuth,
    clouds: p.sky.clouds,
    cloudCoverage: p.sky.coverage,
    turbidity: p.sky.turbidity ?? env.sky.turbidity,
    ...over
  };
  env.weather = { ...env.weather, fogDensity: p.sky.fog ?? 0, ...weather };
  env.params = { __clear: 3.2 };
  scene.environment = env;
}

function add(scene: SceneDoc, ...objs: SceneObject[]) {
  for (const o of objs) {
    scene.objects[o.id] = o;
    scene.order.push(o.id);
    if (o.kind === 'camera' && !scene.activeCameraId) scene.activeCameraId = o.id;
  }
}

function key(frame: number, t: Transform | number[], interp: Keyframe['interp'] = 'bezier'): Keyframe {
  const value = Array.isArray(t) ? t : [...t.position, ...t.rotation, ...t.scale];
  return { frame, value, interp };
}

function track(targetId: string, property: Track['property'], keys: Keyframe[]): Track {
  return { id: createId('track'), targetId, property, keys, muted: false };
}

function camKeys(cam: SceneObject, frames: Array<[number, Vec3T, Vec3T]>): Track {
  return track(
    cam.id,
    'transform',
    frames.map(([f, pos, target]) => key(f, { position: pos, rotation: aimEuler(pos, target), scale: [1, 1, 1] }))
  );
}

function marker(frame: number, label: string, cameraId: string | null, color = '#f5a524'): Marker {
  return { id: createId('marker'), frame, label, color, cameraId };
}

function project(name: string, fill: (scene: SceneDoc) => void): ProjectDoc {
  const p = newProject(name);
  p.scenes[0].name = 'Scene 1';
  fill(p.scenes[0]);
  return p;
}

function lights(scene: SceneDoc, templateId: string, subject: Vec3T, cameraPos: Vec3T) {
  const t = LIGHTING_TEMPLATES.find((l) => l.id === templateId)!;
  add(scene, ...buildLightingTemplate(t, subject, cameraPos));
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'blank',
    name: 'Blank Studio',
    description: 'Sound stage, one ALEXA Mini LF on a tripod and a three-point setup.',
    build: () =>
      project('Untitled Project', (s) => {
        setEnvironment(s, 'studio');
        const actor = newCharacter('male-adult', [0, 0, -3], 0);
        const cam = newCamera([0, 1.6, 1.5], [0, 1.5, -3], 'Camera A');
        add(s, actor, cam);
        lights(s, 'three-point', [0, 0, -3], [0, 1.6, 1.5]);
      })
  },
  {
    id: 'interview',
    name: 'Interview',
    description: 'Seated interview in an office: A camera (medium) + B camera (profile), soft key, kicker.',
    build: () =>
      project('Interview', (s) => {
        setEnvironment(s, 'office', { timeOfDay: 14, useTimeOfDay: true });
        const subject = newCharacter('business-f', [0, 0, 0], 30, { clip: 'sit' }, 'Interviewee');
        const host = newCharacter('business', [1.4, 0, 1.6], 210, { clip: 'sit' }, 'Interviewer');
        add(s, subject, host, newProp('chair', [0, 0, 0], 30), newProp('chair', [1.4, 0, 1.6], 210));
        const a = newCamera([0.9, 1.2, 2.2], [0, 1.15, 0], 'A Cam – MCU', { bodyId: 'sony-fx9', lensId: 'zeiss-cp3-85' });
        const b = newCamera([-2.2, 1.25, 0.8], [0, 1.15, 0], 'B Cam – Profile', { bodyId: 'sony-fx6', lensId: 'zeiss-cp3-50' });
        add(s, a, b);
        lights(s, 'interview', [0, 0, 0], [0.9, 1.2, 2.2]);
        s.timeline.markers.push(marker(0, 'A Cam', a.id), marker(96, 'B Cam', b.id, '#4cc9f0'), marker(168, 'A Cam', a.id));
      })
  },
  {
    id: 'dialogue',
    name: 'Dialogue (Shot / Reverse)',
    description: 'Two characters in a living room with over-the-shoulder A/B cameras and camera cuts.',
    build: () =>
      project('Dialogue Scene', (s) => {
        setEnvironment(s, 'living-room', { timeOfDay: 17.5, useTimeOfDay: true });
        const c1 = newCharacter('female-adult', [-0.8, 0, 0], 90, { clip: 'talk', lookAtId: null }, 'Anna');
        const c2 = newCharacter('male-adult-casual', [0.8, 0, 0], -90, { clip: 'idle' }, 'Ben');
        c1.kind === 'character' && (c1.data.lookAtId = c2.id);
        c2.kind === 'character' && (c2.data.lookAtId = c1.id);
        add(s, c1, c2);
        const a = newCamera([1.6, 1.55, 0.55], [-0.8, 1.55, 0], 'A – OTS on Anna', { lensId: 'cooke-s7i-50' });
        const b = newCamera([-1.6, 1.55, -0.55], [0.8, 1.6, 0], 'B – OTS on Ben', { lensId: 'cooke-s7i-50' });
        const w = newCamera([0, 1.4, 3.2], [0, 1.2, 0], 'C – Two-shot', { lensId: 'cooke-s7i-32' });
        add(s, a, b, w);
        lights(s, 'loop', [0, 0, 0], [0, 1.4, 3.2]);
        s.timeline.durationFrames = 288;
        s.timeline.markers.push(marker(0, 'Two-shot', w.id), marker(72, 'OTS Anna', a.id), marker(144, 'OTS Ben', b.id, '#4cc9f0'), marker(216, 'OTS Anna', a.id));
      })
  },
  {
    id: 'car-chase',
    name: 'Car Chase',
    description: 'Highway with a hero car, a police car in pursuit and a tracking vehicle camera.',
    build: () =>
      project('Car Chase', (s) => {
        setEnvironment(s, 'highway', { timeOfDay: 16, useTimeOfDay: true });
        const hero = newProp('car', [2.6, 0, 40], 180, '#c1121f', 'Hero Car');
        const cop = newProp('police-car', [2.6, 0, 52], 180, null, 'Police Car');
        add(s, hero, cop);
        s.timeline.durationFrames = 240;
        s.timeline.tracks.push(
          track(hero.id, 'transform', [key(0, [2.6, 0, 40, 0, 180, 0, 1, 1, 1], 'linear'), key(240, [2.6, 0, -60, 0, 180, 0, 1, 1, 1], 'linear')]),
          track(cop.id, 'transform', [key(0, [2.6, 0, 52, 0, 180, 0, 1, 1, 1], 'linear'), key(240, [-0.4, 0, -44, 0, 190, 0, 1, 1, 1], 'linear')])
        );
        const cam = newCamera([7, 1.2, 36], [2.6, 0.8, 40], 'Tracking Car Cam', { rig: 'vehicle', lensId: 'zeiss-supreme-29' });
        const drone = newCamera([-20, 25, 60], [2.6, 0, 30], 'Drone', { rig: 'drone', bodyId: 'bmd-pyxis-6k', lensId: 'zeiss-supreme-21' });
        add(s, cam, drone);
        s.timeline.tracks.push(
          camKeys(cam, [
            [0, [7, 1.2, 36], [2.6, 0.8, 40]],
            [240, [7, 1.2, -64], [2.6, 0.8, -60]]
          ]),
          camKeys(drone, [
            [0, [-20, 25, 60], [2.6, 0, 40]],
            [240, [-10, 18, -30], [2.6, 0, -55]]
          ])
        );
        s.timeline.tracks.forEach((t) => t.targetId === cam.id && t.keys.forEach((k) => (k.interp = 'linear')));
        s.timeline.markers.push(marker(0, 'Drone wide', drone.id), marker(96, 'Tracking', cam.id, '#4cc9f0'));
      })
  },
  {
    id: 'horror',
    name: 'Horror Corridor',
    description: 'Abandoned hospital corridor at night, under-lit figure, slow push-in.',
    build: () =>
      project('Horror Corridor', (s) => {
        setEnvironment(s, 'hospital', { mode: 'color', color: '#020203' }, { fogDensity: 0.02, fogColor: '#1a2024' });
        const ghost = newCharacter('victorian', [0, 0, -6], 0, { clip: 'stand', expression: 'sad' }, 'Figure');
        add(s, ghost);
        const cam = newCamera([0, 1.5, 2], [0, 1.5, -6], 'Push-in', { rig: 'dolly', lensId: 'cooke-panchro-classic-40' });
        if (cam.kind === 'camera') cam.data.post = applyLook(cam.data.post, 'horror');
        add(s, cam);
        lights(s, 'horror', [0, 0, -6], [0, 1.5, 2]);
        s.timeline.tracks.push(
          camKeys(cam, [
            [0, [0, 1.5, 2], [0, 1.5, -6]],
            [240, [0, 1.55, -3.2], [0, 1.6, -6]]
          ]),
          track(cam.id, 'focusDistance', [key(0, [8]), key(240, [2.8])])
        );
      })
  },
  {
    id: 'music-video',
    name: 'Music Video',
    description: 'Dancer on the cyc with neon rims and an orbiting gimbal move.',
    build: () =>
      project('Music Video', (s) => {
        setEnvironment(s, 'studio');
        const dancer = newCharacter('cyber', [0, 0, -2], 0, { clip: 'dance' }, 'Performer');
        add(s, dancer);
        const cam = newCamera([0, 1.4, 1.5], [0, 1.2, -2], 'Gimbal Orbit', { rig: 'gimbal', lensId: 'arri-signature-prime-25', targetId: dancer.id });
        if (cam.kind === 'camera') cam.data.post = applyLook(cam.data.post, 'musicvideo');
        add(s, cam);
        lights(s, 'scifi-neon', [0, 0, -2], [0, 1.4, 1.5]);
        const pts: Array<[number, Vec3T, Vec3T]> = [];
        for (let i = 0; i <= 4; i++) {
          const a = (i / 4) * Math.PI * 1.2 - 0.6;
          pts.push([i * 60, [Math.sin(a) * 3.2, 1.2 + Math.sin(i) * 0.3, -2 + Math.cos(a) * 3.2], [0, 1.2, -2]]);
        }
        s.timeline.tracks.push(camKeys(cam, pts));
        s.timeline.tracks.forEach((t) => t.targetId === cam.id && t.keys.forEach((k) => (k.interp = 'smooth')));
      })
  },
  {
    id: 'product',
    name: 'Product Commercial',
    description: 'Table-top product shot: macro-ish slider move, high-key look.',
    build: () =>
      project('Product Commercial', (s) => {
        setEnvironment(s, 'studio');
        const table = newProp('table', [0, 0, -1.5], 0, '#efefef', 'Table');
        const bottle = newProp('bottle', [0, 0.76, -1.5], 0, '#2a9d8f', 'Product');
        const cup = newProp('cup', [0.3, 0.76, -1.6], 0, '#e9c46a', 'Cup');
        add(s, table, bottle, cup);
        const cam = newCamera([-0.5, 0.95, -0.7], [0, 0.88, -1.5], 'Slider', { rig: 'slider', lensId: 'zeiss-supreme-100' }, { aperture: 4 });
        if (cam.kind === 'camera') cam.data.post = applyLook(cam.data.post, 'commercial');
        add(s, cam);
        lights(s, 'high-key', [0, 0.75, -1.5], [-0.5, 0.95, -0.7]);
        s.timeline.tracks.push(
          camKeys(cam, [
            [0, [-0.5, 0.95, -0.7], [0, 0.88, -1.5]],
            [240, [0.5, 0.95, -0.7], [0, 0.88, -1.5]]
          ])
        );
      })
  },
  {
    id: 'fight',
    name: 'Action Fight',
    description: 'Warehouse fight with handheld camera shake and hard top light.',
    build: () =>
      project('Action Fight', (s) => {
        setEnvironment(s, 'warehouse');
        const a = newCharacter('soldier', [-0.6, 0, -3], 90, { clip: 'fight' }, 'Fighter A');
        const b = newCharacter('construction', [0.6, 0, -3], -90, { clip: 'fight', clipOffset: 0.4 }, 'Fighter B');
        add(s, a, b);
        const cam = newCamera([0.4, 1.5, -1], [0, 1.3, -3], 'Handheld', { rig: 'handheld', bodyId: 'red-komodo-x', lensId: 'zeiss-cp3-25', shake: 0.6 });
        if (cam.kind === 'camera') cam.data.post = applyLook(cam.data.post, 'thriller');
        add(s, cam);
        lights(s, 'low-key', [0, 0, -3], [0.4, 1.5, -1]);
      })
  },
  {
    id: 'walk-talk',
    name: 'Walk & Talk',
    description: 'Two characters walking down a city street, Steadicam leading them backwards.',
    build: () =>
      project('Walk and Talk', (s) => {
        setEnvironment(s, 'city-street', { timeOfDay: 10, useTimeOfDay: true });
        const a = newCharacter('business', [-0.5, 0, 10], 180, { clip: 'walk', rootMotion: true }, 'Walker A');
        const b = newCharacter('female-adult', [0.5, 0, 10], 180, { clip: 'walk', rootMotion: true }, 'Walker B');
        add(s, a, b);
        const cam = newCamera([0, 1.6, 6.5], [0, 1.5, 10], 'Steadicam', { rig: 'steadicam', lensId: 'arri-signature-prime-35', shake: 0.15 });
        add(s, cam);
        const dur = 240;
        const dist = (1.4 * dur) / 24;
        s.timeline.durationFrames = dur;
        s.timeline.tracks.push(
          camKeys(cam, [
            [0, [0, 1.6, 6.5], [0, 1.5, 10]],
            [dur, [0, 1.6, 6.5 - dist], [0, 1.5, 10 - dist]]
          ])
        );
        s.timeline.tracks.forEach((t) => t.targetId === cam.id && t.keys.forEach((k) => (k.interp = 'linear')));
      })
  },
  {
    id: 'scifi',
    name: 'Sci-Fi Corridor',
    description: 'Space station module, astronaut, slow crane-down reveal.',
    build: () =>
      project('Sci-Fi Corridor', (s) => {
        setEnvironment(s, 'space-station');
        const astro = newCharacter('astronaut', [0, 0.2, -4], 0, { clip: 'look' }, 'Astronaut');
        add(s, astro);
        const cam = newCamera([0, 3.4, 1], [0, 1.5, -4], 'Crane', { rig: 'crane', lensId: 'arri-signature-prime-21' });
        if (cam.kind === 'camera') cam.data.post = applyLook(cam.data.post, 'scifi');
        add(s, cam);
        s.timeline.tracks.push(
          camKeys(cam, [
            [0, [0, 3.4, 1], [0, 1.5, -4]],
            [200, [0.6, 1.4, -1], [0, 1.6, -4]]
          ])
        );
      })
  },
  {
    id: 'beach-drone',
    name: 'Beach at Sunset (Drone)',
    description: 'Golden hour beach, figure walking, drone fly-over with anamorphic flares.',
    build: () =>
      project('Beach Sunset', (s) => {
        setEnvironment(s, 'beach', { timeOfDay: 18.4, useTimeOfDay: true });
        const walker = newCharacter('female-adult-dress', [0, 0, 0], 90, { clip: 'walk', rootMotion: true }, 'Walker');
        add(s, walker);
        const cam = newCamera([-12, 12, 18], [0, 0.5, 0], 'Drone', { rig: 'drone', lensId: 'cooke-anamorphic-i-40', bodyId: 'arri-alexa-35' });
        if (cam.kind === 'camera') {
          cam.data.optics.lensFlare = true;
          cam.data.optics.anamorphicStreaks = 0.6;
          cam.data.post = applyLook(cam.data.post, 'hollywood');
        }
        add(s, cam);
        s.timeline.tracks.push(
          camKeys(cam, [
            [0, [-12, 12, 18], [0, 0.5, 0]],
            [240, [18, 6, -6], [12, 0.5, 0]]
          ])
        );
      })
  }
];
