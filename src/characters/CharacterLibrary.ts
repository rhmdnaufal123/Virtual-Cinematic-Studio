/**
 * Character presets for the procedural articulated mannequin (see Mannequin.ts).
 * Presets define proportions, wardrobe colours and accessories. Heights are typical adult
 * statures and can be edited per character.
 */

export type Accessory =
  | 'hair-short'
  | 'hair-long'
  | 'hair-bun'
  | 'bald'
  | 'beard'
  | 'cap'
  | 'police-hat'
  | 'helmet'
  | 'hardhat'
  | 'nurse-cap'
  | 'wizard-hat'
  | 'space-helmet'
  | 'tricorn'
  | 'labcoat'
  | 'hi-vis-vest'
  | 'tactical-vest'
  | 'tie'
  | 'skirt'
  | 'cape'
  | 'backpack'
  | 'glasses'
  | 'stethoscope'
  | 'belt';

export type CharacterCategory =
  | 'male-adult'
  | 'female-adult'
  | 'teenager'
  | 'child'
  | 'elderly'
  | 'police'
  | 'doctor'
  | 'nurse'
  | 'soldier'
  | 'business'
  | 'construction'
  | 'fantasy'
  | 'scifi'
  | 'historical'
  | 'extra';

export interface CharacterPreset {
  id: string;
  name: string;
  category: CharacterCategory;
  heightM: number;
  build: number;
  /** Shoulder width multiplier (1 = average male). */
  shoulders: number;
  hips: number;
  /** Head size relative to height (children have larger heads). */
  headScale: number;
  skinTone: string;
  colors: { top: string; bottom: string; shoes: string; hair: string; accent: string };
  accessories: Accessory[];
  /** Spine curvature for elderly posture (degrees). */
  stoop?: number;
}

export const CHARACTER_CATEGORY_LABELS: Record<CharacterCategory, string> = {
  'male-adult': 'Male Adult',
  'female-adult': 'Female Adult',
  teenager: 'Teenager',
  child: 'Child',
  elderly: 'Elderly',
  police: 'Police Officer',
  doctor: 'Doctor',
  nurse: 'Nurse',
  soldier: 'Soldier',
  business: 'Business Person',
  construction: 'Construction Worker',
  fantasy: 'Fantasy',
  scifi: 'Sci-Fi',
  historical: 'Historical',
  extra: 'Background Extra'
};

export const CHARACTER_PRESETS: CharacterPreset[] = [
  { id: 'male-adult', name: 'Male Adult', category: 'male-adult', heightM: 1.78, build: 1, shoulders: 1, hips: 1, headScale: 1, skinTone: '#d29f7c', colors: { top: '#3d5a80', bottom: '#2b2d42', shoes: '#1d1d1f', hair: '#2a1b12', accent: '#e0e0e0' }, accessories: ['hair-short', 'belt'] },
  { id: 'male-adult-casual', name: 'Male Casual (Beard)', category: 'male-adult', heightM: 1.82, build: 1.08, shoulders: 1.05, hips: 1, headScale: 1, skinTone: '#b07c58', colors: { top: '#6b705c', bottom: '#3a4750', shoes: '#5b3a29', hair: '#1a120c', accent: '#cb997e' }, accessories: ['hair-short', 'beard'] },
  { id: 'female-adult', name: 'Female Adult', category: 'female-adult', heightM: 1.65, build: 0.9, shoulders: 0.86, hips: 1.08, headScale: 1, skinTone: '#e7b99a', colors: { top: '#9d4edd', bottom: '#22223b', shoes: '#111111', hair: '#3b2416', accent: '#f1f1f1' }, accessories: ['hair-long'] },
  { id: 'female-adult-dress', name: 'Female (Dress)', category: 'female-adult', heightM: 1.68, build: 0.88, shoulders: 0.85, hips: 1.08, headScale: 1, skinTone: '#8d5a3b', colors: { top: '#c1121f', bottom: '#c1121f', shoes: '#000000', hair: '#0e0a08', accent: '#fdf0d5' }, accessories: ['hair-bun', 'skirt'] },
  { id: 'teenager', name: 'Teenager', category: 'teenager', heightM: 1.62, build: 0.85, shoulders: 0.9, hips: 0.95, headScale: 1.06, skinTone: '#f3d2bd', colors: { top: '#ef476f', bottom: '#073b4c', shoes: '#f8f9fa', hair: '#6f4518', accent: '#ffd166' }, accessories: ['hair-short', 'backpack', 'cap'] },
  { id: 'child', name: 'Child', category: 'child', heightM: 1.2, build: 0.85, shoulders: 0.85, hips: 0.9, headScale: 1.3, skinTone: '#e7b99a', colors: { top: '#06d6a0', bottom: '#118ab2', shoes: '#ef476f', hair: '#8b5a2b', accent: '#ffd166' }, accessories: ['hair-short'] },
  { id: 'elderly', name: 'Elderly', category: 'elderly', heightM: 1.68, build: 0.95, shoulders: 0.92, hips: 1, headScale: 1, skinTone: '#d29f7c', colors: { top: '#8d99ae', bottom: '#5c5552', shoes: '#3e2723', hair: '#d9d9d9', accent: '#a68a64' }, accessories: ['hair-short', 'glasses'], stoop: 12 },
  { id: 'police', name: 'Police Officer', category: 'police', heightM: 1.8, build: 1.08, shoulders: 1.05, hips: 1, headScale: 1, skinTone: '#b07c58', colors: { top: '#14213d', bottom: '#14213d', shoes: '#050505', hair: '#1a120c', accent: '#d4af37' }, accessories: ['police-hat', 'tactical-vest', 'belt', 'tie'] },
  { id: 'doctor', name: 'Doctor', category: 'doctor', heightM: 1.75, build: 0.98, shoulders: 1, hips: 1, headScale: 1, skinTone: '#e7b99a', colors: { top: '#7fa8c9', bottom: '#2f3e46', shoes: '#212121', hair: '#3b2416', accent: '#ffffff' }, accessories: ['hair-short', 'labcoat', 'stethoscope', 'glasses'] },
  { id: 'nurse', name: 'Nurse', category: 'nurse', heightM: 1.66, build: 0.92, shoulders: 0.88, hips: 1.05, headScale: 1, skinTone: '#8d5a3b', colors: { top: '#48cae4', bottom: '#48cae4', shoes: '#f8f9fa', hair: '#140d09', accent: '#ffffff' }, accessories: ['hair-bun', 'stethoscope'] },
  { id: 'soldier', name: 'Soldier', category: 'soldier', heightM: 1.8, build: 1.12, shoulders: 1.08, hips: 1.02, headScale: 1, skinTone: '#d29f7c', colors: { top: '#556b2f', bottom: '#4b5320', shoes: '#2b2118', hair: '#2a1b12', accent: '#3b3b2e' }, accessories: ['helmet', 'tactical-vest', 'belt', 'backpack'] },
  { id: 'business', name: 'Business Person', category: 'business', heightM: 1.78, build: 1, shoulders: 1.02, hips: 1, headScale: 1, skinTone: '#f3d2bd', colors: { top: '#1f2933', bottom: '#1f2933', shoes: '#0b0b0b', hair: '#2a1b12', accent: '#9b2226' }, accessories: ['hair-short', 'tie'] },
  { id: 'business-f', name: 'Business Woman', category: 'business', heightM: 1.68, build: 0.9, shoulders: 0.88, hips: 1.06, headScale: 1, skinTone: '#b07c58', colors: { top: '#343a40', bottom: '#343a40', shoes: '#0b0b0b', hair: '#1a120c', accent: '#e9ecef' }, accessories: ['hair-bun', 'skirt'] },
  { id: 'construction', name: 'Construction Worker', category: 'construction', heightM: 1.79, build: 1.15, shoulders: 1.1, hips: 1.03, headScale: 1, skinTone: '#b07c58', colors: { top: '#5c677d', bottom: '#33415c', shoes: '#6f4518', hair: '#1a120c', accent: '#ff9f1c' }, accessories: ['hardhat', 'hi-vis-vest', 'belt'] },
  { id: 'knight', name: 'Knight', category: 'fantasy', heightM: 1.85, build: 1.2, shoulders: 1.15, hips: 1.05, headScale: 1, skinTone: '#d29f7c', colors: { top: '#adb5bd', bottom: '#6c757d', shoes: '#495057', hair: '#2a1b12', accent: '#9d0208' }, accessories: ['helmet', 'cape', 'belt'] },
  { id: 'wizard', name: 'Wizard', category: 'fantasy', heightM: 1.8, build: 0.95, shoulders: 0.95, hips: 1.05, headScale: 1, skinTone: '#e7b99a', colors: { top: '#3a0ca3', bottom: '#3a0ca3', shoes: '#2b2118', hair: '#e9ecef', accent: '#ffd60a' }, accessories: ['wizard-hat', 'beard', 'skirt', 'cape'] },
  { id: 'astronaut', name: 'Astronaut', category: 'scifi', heightM: 1.82, build: 1.2, shoulders: 1.12, hips: 1.08, headScale: 1.05, skinTone: '#d29f7c', colors: { top: '#f1f3f5', bottom: '#f1f3f5', shoes: '#adb5bd', hair: '#2a1b12', accent: '#ff6b00' }, accessories: ['space-helmet', 'backpack'] },
  { id: 'cyber', name: 'Cyber Operative', category: 'scifi', heightM: 1.76, build: 1, shoulders: 1, hips: 1, headScale: 1, skinTone: '#8d5a3b', colors: { top: '#111827', bottom: '#111827', shoes: '#0b0b0b', hair: '#00f5d4', accent: '#00f5d4' }, accessories: ['hair-short', 'tactical-vest', 'glasses'] },
  { id: 'pirate', name: '18th-c. Captain', category: 'historical', heightM: 1.75, build: 1, shoulders: 1, hips: 1, headScale: 1, skinTone: '#d29f7c', colors: { top: '#6a040f', bottom: '#f8f9fa', shoes: '#212529', hair: '#2a1b12', accent: '#d4a537' }, accessories: ['tricorn', 'beard', 'belt', 'cape'] },
  { id: 'victorian', name: 'Victorian Lady', category: 'historical', heightM: 1.62, build: 0.88, shoulders: 0.85, hips: 1.1, headScale: 1, skinTone: '#f3d2bd', colors: { top: '#344e41', bottom: '#344e41', shoes: '#1b1b1b', hair: '#6f4518', accent: '#dad7cd' }, accessories: ['hair-bun', 'skirt'] },
  { id: 'extra-1', name: 'Background Extra A', category: 'extra', heightM: 1.74, build: 1, shoulders: 1, hips: 1, headScale: 1, skinTone: '#b07c58', colors: { top: '#8a8a8a', bottom: '#4a4a4a', shoes: '#222222', hair: '#222222', accent: '#aaaaaa' }, accessories: ['hair-short'] },
  { id: 'extra-2', name: 'Background Extra B', category: 'extra', heightM: 1.64, build: 0.92, shoulders: 0.88, hips: 1.05, headScale: 1, skinTone: '#e7b99a', colors: { top: '#a3b18a', bottom: '#3d405b', shoes: '#222222', hair: '#5e3023', accent: '#aaaaaa' }, accessories: ['hair-long'] }
];

export function getCharacterPreset(id: string): CharacterPreset {
  return CHARACTER_PRESETS.find((p) => p.id === id) ?? CHARACTER_PRESETS[0];
}

export const ANIMATION_CLIPS: Array<{ id: string; name: string; loop: boolean; speed: number }> = [
  { id: 'idle', name: 'Idle', loop: true, speed: 0 },
  { id: 'stand', name: 'Stand (neutral)', loop: true, speed: 0 },
  { id: 'walk', name: 'Walk', loop: true, speed: 1.4 },
  { id: 'run', name: 'Run', loop: true, speed: 3.6 },
  { id: 'sprint', name: 'Sprint', loop: true, speed: 6.5 },
  { id: 'sit', name: 'Sit', loop: true, speed: 0 },
  { id: 'kneel', name: 'Kneel', loop: true, speed: 0 },
  { id: 'lie', name: 'Lie Down', loop: true, speed: 0 },
  { id: 'jump', name: 'Jump', loop: true, speed: 0 },
  { id: 'turn', name: 'Turn', loop: true, speed: 0 },
  { id: 'look', name: 'Look Around', loop: true, speed: 0 },
  { id: 'talk', name: 'Talk', loop: true, speed: 0 },
  { id: 'point', name: 'Point', loop: true, speed: 0 },
  { id: 'wave', name: 'Wave', loop: true, speed: 0 },
  { id: 'fight', name: 'Fight Stance / Punch', loop: true, speed: 0 },
  { id: 'dance', name: 'Dance', loop: true, speed: 0 },
  { id: 'phone', name: 'Phone Call', loop: true, speed: 0 },
  { id: 'custom', name: 'Custom Pose (manual)', loop: true, speed: 0 }
];

export const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR', 'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR'] as const;
export type JointName = (typeof JOINTS)[number];

export const JOINT_LABELS: Record<JointName, string> = {
  hips: 'Hips / Pelvis',
  spine: 'Spine',
  chest: 'Chest',
  neck: 'Neck',
  head: 'Head',
  shoulderL: 'Left Shoulder',
  elbowL: 'Left Elbow',
  wristL: 'Left Wrist',
  shoulderR: 'Right Shoulder',
  elbowR: 'Right Elbow',
  wristR: 'Right Wrist',
  hipL: 'Left Hip',
  kneeL: 'Left Knee',
  ankleL: 'Left Ankle',
  hipR: 'Right Hip',
  kneeR: 'Right Knee',
  ankleR: 'Right Ankle'
};
