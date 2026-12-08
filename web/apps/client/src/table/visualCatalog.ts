// The only place that maps game data to art: every color, material value and model choice of the table, copied from
// godot/scripts/VisualCatalog.cs and SceneModels.cs. Pure data (no Three.js), so it can be read anywhere; colors are
// Godot's sRGB values, and the table code converts them.
import type { CofferFace, Feature, Shrine, Terrain, UnitKind } from '@shackle/rules';

/** An sRGB color with alpha, as Godot's `Color`. */
export type Rgba = { readonly r: number; readonly g: number; readonly b: number; readonly a: number };

export function rgba(r: number, g: number, b: number, a = 1): Rgba {
  return { r, g, b, a };
}

/** Godot `Color.Darkened`: toward black by `amount` (alpha kept). */
export function darkened(c: Rgba, amount: number): Rgba {
  return rgba(c.r * (1 - amount), c.g * (1 - amount), c.b * (1 - amount), c.a);
}

/** Godot `Color.Lightened`: toward white by `amount` (alpha kept). */
export function lightened(c: Rgba, amount: number): Rgba {
  return rgba(c.r + (1 - c.r) * amount, c.g + (1 - c.g) * amount, c.b + (1 - c.b) * amount, c.a);
}

/** Godot `Color * Color`, component-wise, alpha included. */
export function times(a: Rgba, b: Rgba): Rgba {
  return rgba(a.r * b.r, a.g * b.g, a.b * b.b, a.a * b.a);
}

/** Godot `Color * float`, alpha included. */
export function scaled(c: Rgba, f: number): Rgba {
  return rgba(c.r * f, c.g * f, c.b * f, c.a * f);
}

/** Godot `Color.FromHsv`. */
export function fromHsv(h: number, s: number, v: number): Rgba {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  switch (((i % 6) + 6) % 6) {
    case 0: return rgba(v, t, p);
    case 1: return rgba(q, v, p);
    case 2: return rgba(p, v, t);
    case 3: return rgba(p, q, v);
    case 4: return rgba(t, p, v);
    default: return rgba(v, p, q);
  }
}

const WHITE = rgba(1, 1, 1);

// ---------- terrain ----------

/** A column's top cap: green grass, grey rock, translucent blue water (alpha is its opacity), glowing lava, ice. */
export function terrainTop(terrain: Terrain): Rgba {
  switch (terrain) {
    case 'Rock': return rgba(0.40, 0.38, 0.36);
    case 'Water': return rgba(0.11, 0.22, 0.26, 0.84);
    case 'Lava': return rgba(0.42, 0.12, 0.05);
    case 'Ice': return rgba(0.80, 0.90, 0.97);
    default: return rgba(0.24, 0.35, 0.16); // a muted moss green
  }
}

/** A column's sides: earth under grass and water, darker stone under rock, cooled crust under lava, packed snow under ice. */
export function terrainSide(terrain: Terrain): Rgba {
  switch (terrain) {
    case 'Rock': return rgba(0.30, 0.29, 0.28);
    case 'Water': return rgba(0.30, 0.23, 0.16);
    case 'Lava': return rgba(0.16, 0.11, 0.10);
    case 'Ice': return rgba(0.55, 0.64, 0.72);
    default: return rgba(0.40, 0.29, 0.19);
  }
}

/** The glow in the seams between a lava top's crust plates. Pulses between the two strengths below. */
export const LAVA_EMISSION = rgba(1, 0.36, 0.06);
export const LAVA_GLOW_MIN = 0.75;
export const LAVA_GLOW_MAX = 1.35;
/** Ice roughness: glossy, so the sun glints off it. */
export const ICE_ROUGHNESS = 0.15;

export function shrineName(shrine: Shrine): string {
  switch (shrine) {
    case 'Ember': return 'Ember Shrine';
    case 'Iron': return 'Iron Shrine';
    case 'Wind': return 'Wind Shrine';
    default: return '';
  }
}

/** The glow of a shrine's rune on its hex: ember orange, cold iron blue, pale wind green. */
export function shrineColor(shrine: Shrine): Rgba {
  switch (shrine) {
    case 'Ember': return rgba(1, 0.42, 0.12);
    case 'Iron': return rgba(0.55, 0.7, 1);
    case 'Wind': return rgba(0.55, 1, 0.7);
    default: return WHITE;
  }
}

/** Terrain pieces: pine trunks and needles, boulders, mountain rock and snow. */
export const TREE_TRUNK = rgba(0.36, 0.24, 0.14);
export const TREE_NEEDLES = rgba(0.09, 0.2, 0.12);
export const BOULDER_STONE = rgba(0.50, 0.49, 0.47);
export const MOUNTAIN_STONE = rgba(0.36, 0.34, 0.33);
export const MOUNTAIN_SNOW = rgba(0.93, 0.95, 0.98);

// ---------- photo textures (Poly Haven, CC0) ----------

/** Under the served root (`public/`), where copy-assets puts godot/assets/free. */
export const TEXTURE_DIR = 'assets/free/polyhaven/textures/';
export const KENNEY_DIR = 'assets/free/kenney/';

/**
 * A photo texture laid in world space (Godot's world triplanar): `{name}_diff/_nor/_rough.jpg`, multiplied by `tint`,
 * repeated `scale` times per world unit.
 */
export type TextureSpec = { readonly name: string; readonly tint: Rgba; readonly scale: number };

/** Takes the scans' brown cast out of the rock, toward a cold gunmetal grey. */
export const STONE_TINT = rgba(0.72, 0.77, 0.87);

/** The textured top for a land terrain (`jitter` is the hex's height/tint jitter), or null for water and lava. */
export function texturedTop(terrain: Terrain, jitter: Rgba): TextureSpec | null {
  switch (terrain) {
    case 'Ground': return { name: 'leafy_grass', tint: times(jitter, rgba(0.6, 0.72, 0.5)), scale: 0.45 };
    case 'Rock': return { name: 'rock_ground_02', tint: times(jitter, STONE_TINT), scale: 0.45 };
    case 'Ice': return { name: 'snow_02', tint: times(jitter, rgba(1, 1.03, 1.1)), scale: 0.35 };
    default: return null;
  }
}

/** The textured sides for a terrain, or null (lava keeps its flat crust). */
export function texturedSide(terrain: Terrain): TextureSpec | null {
  switch (terrain) {
    case 'Rock':
    case 'Ice': return { name: 'rock_ground', tint: scaled(STONE_TINT, 0.8), scale: 0.6 };
    case 'Ground':
    case 'Water': return { name: 'excavated_soil_wall', tint: rgba(0.7, 0.62, 0.55), scale: 0.6 };
    default: return null;
  }
}

/** The rock hexes' photo stone for a terrain piece's stone surfaces, toned by its flat color. */
export function texturedStone(color: Rgba): TextureSpec {
  const t = times(scaled(color, 2), STONE_TINT);
  return { name: 'rock_ground_02', tint: rgba(t.r, t.g, t.b, 1), scale: 0.6 };
}

/** The ice hexes' photo snow, for the snow caps on mountain pieces. */
export function texturedSnow(): TextureSpec {
  return texturedTop('Ice', WHITE)!;
}

export function texturedTable(): TextureSpec {
  return { name: 'dark_wooden_planks', tint: rgba(0.55, 0.48, 0.42), scale: 0.25 };
}

// ---------- the board ----------

/** A figure burned by lava flashes this before its wound shows. */
export const BURN_COLOR = rgba(1, 0.55, 0.1);
/** The muddy bed seen through a water hex's surface. */
export const WATER_BED = rgba(0.12, 0.16, 0.17);
export const WATER_ROUGHNESS = 0.12;
/** How far a water hex's surface sits below a land column of the same height. */
export const WATER_DROP = 0.15;
/** The dark wood of the table (the flat fallback; the table normally wears `texturedTable`). */
export const TABLE_WOOD = rgba(0.17, 0.10, 0.06);
/** The thin ring around the hex under the cursor. */
export const HOVER_OUTLINE = rgba(1, 0.80, 0.30);
export const GHOST_HEX = rgba(0.85, 0.9, 1, 0.12);
export const GHOST_HEX_RIM = rgba(0.85, 0.9, 1, 0.45);

/** How much darker the seam between two stacked tile layers is than the layer sides (web only: Godot has no layers). */
export const LAYER_SEAM_SHADE = 0.45;

// ---------- players and factions ----------

/** Hand-picked seat colors, far apart in hue (blue, red, green, purple, orange, cyan, pink, white). No gold. */
export const SEAT_COLORS: readonly Rgba[] = [
  rgba(0.2, 0.45, 0.95),
  rgba(0.9, 0.3, 0.25),
  rgba(0.3, 0.78, 0.32),
  rgba(0.66, 0.38, 0.92),
  rgba(0.96, 0.56, 0.14),
  rgba(0.2, 0.8, 0.86),
  rgba(0.95, 0.45, 0.72),
  rgba(0.88, 0.88, 0.86),
];

/** Distinct color for any player seat: the fixed list, then golden-ratio hue steps past it. */
export function playerColor(seat: number): Rgba {
  return seat >= 0 && seat < SEAT_COLORS.length ? SEAT_COLORS[seat]! : fromHsv((0.12 + seat * 0.618034) % 1, 0.7, 0.9);
}

/** A finished turn's chip and a used order on a card: faded toward the panel. */
export const SPENT_ALPHA = 0.35;

/** The color a faction's card names are written in. Unknown factions get a stable hue from their name. */
export function factionColor(faction: string): Rgba {
  if (faction === 'Ironbound') return rgba(0.62, 0.74, 0.88);
  if (faction === 'Unfettered') return rgba(0.96, 0.66, 0.32);
  let hash = 0;
  for (const ch of faction) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) | 0;
  return fromHsv((hash & 0xffff) / 65536, 0.5, 0.95);
}

/** The inner edge of a faction's unit cards. */
export function cardEdgeColor(faction: string): Rgba {
  return darkened(factionColor(faction), 0.35);
}

/** Added to a figure's direction to the board center to choose its facing: a lean toward the default camera (+Z). */
export const FIGURE_CAMERA_LEAN = { x: 0, y: 0, z: 1.4 } as const;

/** Shared model colors: armour and blades, hafts and bows, bare skin. */
export const MODEL_METAL = rgba(0.66, 0.68, 0.72);
export const MODEL_WOOD = rgba(0.46, 0.31, 0.18);
export const MODEL_SKIN = rgba(0.86, 0.68, 0.54);
export const FIGURE_BASE = rgba(0.2, 0.2, 0.21);
export const FIGURE_BASE_RIM = rgba(0.12, 0.12, 0.13);

// ---------- highlights ----------

export const MOVE_HIGHLIGHT = rgba(0.35, 0.55, 1, 0.6);
export const PATH_HIGHLIGHT = rgba(0.55, 0.85, 1, 0.85);
export const ATTACK_HIGHLIGHT = rgba(1, 0.25, 0.2, 0.6);
export const SELECT_HIGHLIGHT = rgba(1, 0.9, 0.3, 0.6);
export const SPECIAL_HIGHLIGHT = rgba(0.7, 0.45, 1, 0.55);
export const CARRY_HIGHLIGHT = rgba(0.95, 0.6, 0.25, 0.6);
export const CARRIED_HIGHLIGHT = rgba(1, 0.8, 0.45, 0.85);
/** Tarnished gold, for order markers and the picked order chip (the UI accent too). */
export const MARKER_COLOR = rgba(0.86, 0.68, 0.36);
export const SELECTED_RING = rgba(1, 0.84, 0.3);
export const FACING_MARK = rgba(0.95, 0.9, 0.75);
export const FRONT_ARC = rgba(1, 0.84, 0.3, 0.16);
export const FACING_ARROW = rgba(0.85, 0.8, 0.65, 0.75);
export const FACING_ARROW_CHOSEN = rgba(1, 0.84, 0.3, 1);

export const WOUND_COLOR = rgba(1, 0.25, 0.2);
export const MEND_COLOR = rgba(0.55, 0.9, 0.6);

// ---------- coffers and powers ----------

export const COFFER_WOOD = rgba(0.28, 0.17, 0.1);
export const COFFER_IRON = rgba(0.32, 0.32, 0.34);
export const COFFER_GLOW = rgba(0.95, 0.8, 0.45);
export const SNARE_COLOR = rgba(0.85, 0.35, 0.3);
export const POWER_COLOR = rgba(0.7, 0.8, 1);

export function cofferFaceName(face: CofferFace): string {
  switch (face) {
    case 'Ember': return `an ${shrineName('Ember')} stone`;
    case 'Iron': return `an ${shrineName('Iron')} stone`;
    case 'Wind': return `a ${shrineName('Wind')} stone`;
    case 'Salve': return 'a salve';
    case 'Snare': return 'a snare';
    default: return 'nothing';
  }
}

export const OMEN_COLOR = rgba(0.75, 0.6, 1);
export const BLOCKED_COLOR = rgba(0.45, 0.7, 1);
export const SHOT_COLOR = rgba(1, 0.6, 0.2);
export const FLOATING_TEXT_OUTLINE = rgba(0, 0, 0, 0.85);

// ---------- sky and sun ----------

export const SKY_TOP = rgba(0.16, 0.19, 0.25);
export const SKY_HORIZON = rgba(0.62, 0.47, 0.33);
export const GROUND_BOTTOM = rgba(0.12, 0.10, 0.08);
export const GROUND_HORIZON = rgba(0.36, 0.28, 0.21);
/** The sun: a warm, late-afternoon gold. */
export const SUN_COLOR = rgba(1, 0.88, 0.72);

// ---------- terrain piece models (SceneModels.cs, Kenney Nature Kit) ----------

export type FeaturePieceSpec = {
  /** Model file names under `KENNEY_DIR`, without `.glb`; one is picked by `hash % length`. */
  readonly models: readonly string[];
  /** The height the model is scaled to (or the most, with `fitWidth`). */
  readonly height: number;
  /** The radius it fills, for picking and, with `fitWidth`, the width it is scaled to. */
  readonly radius: number;
  readonly fitWidth: boolean;
  /** The color for the model's stone surfaces and for its leaf/grass caps. */
  readonly stone: Rgba;
  readonly cap: Rgba;
};

const TREES = ['tree_pineTallA_detailed', 'tree_pineTallB_detailed', 'tree_pineDefaultA', 'tree_pineRoundC'];
const ROCKS = ['rock_largeA', 'rock_largeB', 'rock_largeC', 'stone_largeA'];
const SPIRES = ['rock_tallA', 'rock_tallB', 'rock_tallC', 'rock_tallE'];

/** The model piece for a feature, or null for none. */
export function featurePiece(feature: Feature): FeaturePieceSpec | null {
  switch (feature) {
    case 'Tree': return { models: TREES, height: 1.7, radius: 0.5, fitWidth: false, stone: BOULDER_STONE, cap: TREE_NEEDLES };
    case 'Boulder': return { models: ROCKS, height: 0.6, radius: 0.6, fitWidth: true, stone: BOULDER_STONE, cap: terrainTop('Ground') };
    case 'Mountain': return { models: SPIRES, height: 2.8, radius: 0.7, fitWidth: true, stone: MOUNTAIN_STONE, cap: MOUNTAIN_SNOW };
    default: return null;
  }
}

/**
 * Kenney's own palette clashes with the board, so pieces are recolored by material name: bark → trunk, leaves and
 * grass caps → the cap color, every rock surface → the stone color.
 */
export function recolor(materialName: string, stone: Rgba, cap: Rgba): Rgba {
  if (materialName.startsWith('wood')) return TREE_TRUNK;
  if (materialName.startsWith('leaf') || materialName === 'grass') return cap;
  return stone;
}

/** Whether a Kenney material is a stone surface (it wears the photo stone). */
export function isStone(materialName: string): boolean {
  return !materialName.startsWith('wood') && !materialName.startsWith('leaf') && materialName !== 'grass';
}

// ---------- figures (SceneModels.cs, FigureModels.cs; KayKit Adventurers) ----------

/** Under the served root (`public/`): the KayKit characters, their weapons and the two shared animation rigs. */
export const KAYKIT_DIR = 'assets/free/kaykit/';

/**
 * What a unit's figures are drawn as: a KayKit character (a file under `KAYKIT_DIR`) with an item in each hand slot,
 * or a miniature built in code from primitives (the generic hero or squad figure, or Ruinmaw's beast).
 */
export type ModelSpec =
  | { readonly body: string; readonly right: string | null; readonly left: string | null }
  | { readonly primitive: 'hero' | 'squad' | 'ruinmaw' };

const kay = (body: string, right: string | null, left: string | null) =>
  ({ body: `${body}.glb`, right: right && `${right}.gltf`, left: left && `${left}.gltf` });

/**
 * Every card's KayKit miniature. The first seven are SceneModels.cs `Figures` plus the Linkward Guard on the Knight (in
 * place of its generated model). The rest are chosen by role from data/cards.json: ranged → Ranger with a bow;
 * casters and support → Mage (or the hooded Rogue) with a staff; heavy melee → Barbarian; armoured wardens → Knight;
 * agile fighters → Rogue or Rogue_Hooded with blades. Units sharing a body differ in their hand items, and no two
 * cards share body and items. Only Ruinmaw (large, a beast) is a primitive figure.
 */
const KAYKIT_FIGURES: Readonly<Record<string, { body: string; right: string | null; left: string | null }>> = {
  // SceneModels.cs, and the Linkward Guard ruling.
  warden_halveth: kay('Knight', 'sword_1handed', 'shield_badge'),
  chainspeaker_orra: kay('Mage', 'staff', null),
  gaol_sentinels: kay('Rogue', 'sword_1handed', 'shield_round'),
  kesh_brokenchain: kay('Barbarian', 'axe_2handed', null),
  vell_thornwise: kay('Rogue_Hooded', 'dagger', 'dagger'),
  ashmark_skirmishers: kay('Ranger', null, 'bow_withString'),
  linkward_guard: kay('Knight', 'sword_1handed', 'shield_round'),
  // Wardens: armour. The bell-warden carries a staff for her bell; the hammers swing a two-handed head.
  bellwarden_maud: kay('Knight', 'staff', 'shield_badge'),
  rampart_hammers: kay('Knight', 'axe_2handed', null),
  // Hunters: the crossbow-woman's bow, and the winged hunter's sword and long knife.
  wrenna_twin_quarrels: kay('Ranger', 'dagger', 'bow_withString'),
  gallows_kite: kay('Rogue_Hooded', 'sword_1handed', 'dagger'),
  // Brawlers and raiders: heavy melee on the Barbarian, each with other arms.
  brannoc_unbowed: kay('Barbarian', 'sword_1handed', 'shield_round'),
  brakka_haulbreaker: kay('Barbarian', 'axe_2handed', 'shield_badge'),
  cinderborn_raiders: kay('Barbarian', 'sword_1handed', 'dagger'),
  master_grell: kay('Barbarian', 'staff', null), // the Pitchkeeper and his long pitch-pole
  old_tether: kay('Barbarian', 'axe_2handed', 'shield_round'), // large: drawn ×1.45 on a two-hex base
  // Mystics: staves, told apart by the off hand; the bonesetter carries only her knife.
  sibyl_vash: kay('Mage', 'staff', 'dagger'),
  ossery_linkbinder: kay('Mage', 'staff', 'shield_round'),
  sister_corve: kay('Mage', 'dagger', null),
  ilke_ashmother: kay('Mage', 'staff', 'shield_badge'),
  vessa_ashwhisper: kay('Rogue_Hooded', 'staff', 'dagger'),
  // The slipchain rogue: a blade in each hand, unhooded.
  tamsin_slipchain: kay('Rogue', 'dagger', 'dagger'),
};

/**
 * The model for a card's figures: its KayKit miniature, or Ruinmaw's primitive beast. An id with no entry (a card added
 * without one) gets the generic primitive figure, as does any figure whose KayKit files fail to load.
 */
export function modelFor(cardId: string, kind: UnitKind): ModelSpec {
  const kay = KAYKIT_FIGURES[cardId];
  if (kay) return { ...kay };
  if (cardId === 'ruinmaw') return { primitive: 'ruinmaw' };
  return { primitive: kind === 'Hero' ? 'hero' : 'squad' };
}

/** The shared KayKit rigs and the clips taken from each (same bone names as every character). */
export const KAYKIT_RIGS = [
  { file: 'Rig_Medium_General.glb', clips: ['Idle_A', 'Hit_A', 'Death_A'] },
  { file: 'Rig_Medium_MovementBasic.glb', clips: ['Walking_A'] },
] as const;
export const KAYKIT_CLIPS = { idle: 'Idle_A', walk: 'Walking_A', hit: 'Hit_A', death: 'Death_A' } as const;

/** KayKit's textures are toy-bright: every surface is multiplied by this and made rough, toward weathered paint. */
export const GRIM_TINT = rgba(0.66, 0.6, 0.55);
export const GRIM_ROUGHNESS = 0.9;
/** Capes wear the faction color, darkened by this, so the sides read apart beyond their bases. */
export const CAPE_DARKEN = 0.3;
/** A base's rim: the owner's color darkened by this. */
export const BASE_RIM_DARKEN = 0.45;
/** The active ring: the owner's color lightened toward white by this. */
export const ACTIVE_RING_LIGHTEN = 0.6;
/** Ruinmaw's bone (tusks, horns, spine ridge). */
export const MODEL_BONE = rgba(0.82, 0.76, 0.62);
/** A line of sight drawn for a hovered attack: green when clear, red when blocked (web only). */
export const LOS_CLEAR = rgba(0.45, 0.95, 0.45, 0.9);
export const LOS_BLOCKED = rgba(1, 0.3, 0.25, 0.9);

// ---------- dice (Die3D.cs, DiceStage.cs, DiceTray.cs, InitiativePanel.cs) ----------

/** Godot `new Color("rrggbb")`. */
export function hexColor(hex: string): Rgba {
  const n = parseInt(hex.replace('#', ''), 16);
  return rgba(((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255);
}

/** The combat die's bone, and its darker worn edge. */
export const DIE_BONE = hexColor('e6dcc4');
export const DIE_BONE_EDGE = hexColor('b5a688');
/** The ink of the combat die's marks: the sword, the heater shield and the five-point crest. */
export const BLADE_INK = hexColor('b23a26');
export const SHIELD_INK = hexColor('34598a');
export const CREST_INK = hexColor('a87416');
/** A d20's numbers, the rolled number once it lands, and their outline. */
export const D20_NUMBER = hexColor('f1e8d2');
export const D20_NUMBER_LIT = hexColor('ffd27a');
export const D20_OUTLINE = rgba(0.08, 0.06, 0.05);
/** A die whose face doesn't count for its roll is multiplied by this grey. */
export const DIE_DIM = rgba(0.42, 0.42, 0.42);
/** The omen d20 is the omen color darkened by this; an initiative d20 is its player's color darkened by this. */
export const OMEN_DIE_DARKEN = 0.35;
export const INITIATIVE_DIE_DARKEN = 0.25;
/** The dice tray: its felt, its wooden rim, and its light. */
export const DICE_FELT = hexColor('2b1d18');
export const DICE_TRAY_RIM = rgba(0.27, 0.16, 0.09);
export const DICE_AMBIENT = hexColor('8a8090');
export const DICE_SUN = hexColor('fff1dc');
/** The tray's text: wounds dealt, and the panel behind it. */
export const DICE_WOUNDS_TEXT = hexColor('ff7060');
export const DICE_PANEL = rgba(0.09, 0.065, 0.055, 0.9);
export const DICE_PANEL_TEXT = hexColor('eadfc8');
export const DICE_CAPTION_TEXT = hexColor('999999');

/** Every value above in one object, for the code that takes "the catalog". */
export const visualCatalog = {
  terrainTop, terrainSide, LAVA_EMISSION, LAVA_GLOW_MIN, LAVA_GLOW_MAX, ICE_ROUGHNESS, shrineName, shrineColor,
  TREE_TRUNK, TREE_NEEDLES, BOULDER_STONE, MOUNTAIN_STONE, MOUNTAIN_SNOW,
  TEXTURE_DIR, KENNEY_DIR, STONE_TINT, texturedTop, texturedSide, texturedStone, texturedSnow, texturedTable,
  BURN_COLOR, WATER_BED, WATER_ROUGHNESS, WATER_DROP, TABLE_WOOD, HOVER_OUTLINE, GHOST_HEX, GHOST_HEX_RIM, LAYER_SEAM_SHADE,
  SEAT_COLORS, playerColor, SPENT_ALPHA, factionColor, cardEdgeColor, FIGURE_CAMERA_LEAN,
  MODEL_METAL, MODEL_WOOD, MODEL_SKIN, FIGURE_BASE, FIGURE_BASE_RIM,
  MOVE_HIGHLIGHT, PATH_HIGHLIGHT, ATTACK_HIGHLIGHT, SELECT_HIGHLIGHT, SPECIAL_HIGHLIGHT, CARRY_HIGHLIGHT, CARRIED_HIGHLIGHT,
  MARKER_COLOR, SELECTED_RING, FACING_MARK, FRONT_ARC, FACING_ARROW, FACING_ARROW_CHOSEN, WOUND_COLOR, MEND_COLOR,
  COFFER_WOOD, COFFER_IRON, COFFER_GLOW, SNARE_COLOR, POWER_COLOR, cofferFaceName,
  OMEN_COLOR, BLOCKED_COLOR, SHOT_COLOR, FLOATING_TEXT_OUTLINE,
  SKY_TOP, SKY_HORIZON, GROUND_BOTTOM, GROUND_HORIZON, SUN_COLOR,
  featurePiece, recolor, isStone,
  KAYKIT_DIR, modelFor, KAYKIT_RIGS, KAYKIT_CLIPS, GRIM_TINT, GRIM_ROUGHNESS, CAPE_DARKEN, BASE_RIM_DARKEN, ACTIVE_RING_LIGHTEN,
  MODEL_BONE, LOS_CLEAR, LOS_BLOCKED,
  hexColor, DIE_BONE, DIE_BONE_EDGE, BLADE_INK, SHIELD_INK, CREST_INK, D20_NUMBER, D20_NUMBER_LIT, D20_OUTLINE, DIE_DIM,
  OMEN_DIE_DARKEN, INITIATIVE_DIE_DARKEN, DICE_FELT, DICE_TRAY_RIM, DICE_AMBIENT, DICE_SUN, DICE_WOUNDS_TEXT, DICE_PANEL,
  DICE_PANEL_TEXT, DICE_CAPTION_TEXT,
} as const;

export type VisualCatalog = typeof visualCatalog;
