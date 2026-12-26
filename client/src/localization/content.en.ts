/**
 * Inglés del contenido (S/content está en español), por id: [nombre, descripción]. Las armas conservan su nombre.
 * `content.ts` lo vuelca sobre los catálogos sin tocar su orden (los códigos de clase guardan posiciones).
 */
export type Entry = readonly [name: string, description?: string];
export type Table = Readonly<Record<string, Entry>>;

export const WEAPON_DESC: Readonly<Record<string, string>> = {
  ax14: 'Reliable, balanced assault rifle. 4 body hits at close range; ideal to learn with.',
  kestrel_v: 'Compact bullpup with a high fire rate and soft recoil. Excellent range for its size.',
  corvus_c5: 'Heavy-caliber carbine: only 3 body hits up close, but a short magazine and marked recoil.',
  halcyon_g3: 'Hard-hitting automatic battle rifle with a low fire rate. Rewards burst discipline.',
  vx9: 'High fire rate SMG for close combat. 4 hits up close; loses a lot over distance.',
  nox_s7: 'Quiet and very agile PDW. Discreet shots, ideal for flanking.',
  wraith_5: 'Large-caliber SMG: 3 hits at point-blank range. Demanding recoil and very short range.',
  atlas_r: 'Bolt-action rifle: one bullet to the body or head at any distance; two to the limbs.',
  longinus_sa50: 'Semi-automatic sniper rifle: two body hits, one to the head. Allows a quick follow-up shot.',
  striker_m3: 'Pump-action shotgun: kills in one shot up to 6 m, useless past 18 m.',
  phantom_12: 'Semi-automatic shotgun with a high fire rate. Two quick shots clear a room.',
  bastion_lm5: 'Machine gun with a 100-round magazine. Slow to aim and move, but sustains fire.',
  anvil_hg: 'Drum-fed, heavy-caliber machine gun: 3 body hits, enormous recoil.',
  vectoris: 'Tactical rifle firing three-round bursts. Two bursts up close, excellent accuracy at medium range.',
  sentinel_sd8: 'Semi-automatic marksman rifle: three body hits, two to the head.',
  sparrow_p9: 'Standard-issue semi-automatic pistol. Fast to draw, generous magazine.',
  raven_k2: 'Fully automatic machine pistol. Very high fire rate and spread: for close emergencies only.',
  hades_44: 'Magnum revolver: three body hits, and instant death with a shot to the head.',
};

export const ATTACHMENTS_EN: Table = {
  optic_red_dot: ['R1 Red Dot Sight', 'Unmagnified red dot. Clean picture, slightly slower to bring up.'],
  optic_holo: ['H2 Holographic Sight', 'Wide holographic reticle: more accuracy when aiming at the cost of aim speed.'],
  optic_mid: ['M3 Mid-Range Scope', 'Medium magnification (x2.5). Excellent at distance, clumsy in close combat.'],
  optic_precision: ['P6 Precision Scope', 'High-magnification telescopic sight (x6). Very slow to aim and worse from the hip.'],
  muzzle_suppressor: ['S-40 Suppressor', 'Removes your radar mark when firing. Reduces long-range damage.'],
  muzzle_compensator: ['C3 Compensator', 'Controls vertical recoil, but the shot is heard from further away.'],
  muzzle_brake: ['B2 Muzzle Brake', 'Reduces horizontal drift and speeds up recovery. Louder, and slightly slower to aim.'],
  barrel_short: ['Short Barrel', 'Handier, faster weapon with less effective range.'],
  barrel_standard_plus: ['Reinforced Barrel', 'Improved standard barrel: slightly more range and less recoil, slower aiming.'],
  barrel_long: ['Long Barrel', 'Much more range. Heavier to aim and move.'],
  barrel_heavy: ['Heavy Barrel', 'Steadies your shots at the cost of mobility and aim speed.'],
  grip_vertical: ['V1 Vertical Grip', 'Reduces vertical recoil. Slower aiming and slightly more hip spread.'],
  grip_angled: ['A2 Angled Grip', 'Faster aiming and sprint recovery; vertical recoil rises a little.'],
  grip_ergo: ['E3 Ergonomic Grip', 'Less sideways drift and hip spread, slower weapon swap.'],
  mag_standard_plus: ['Reinforced Magazine', 'Slightly more capacity for slightly slower reloads.'],
  mag_extended: ['Extended Magazine', 'Large capacity and more reserve ammo. Slow reload and a heavier weapon.'],
  mag_fast: ['Fast Magazine', 'Much faster reloads with fewer rounds per magazine.'],
  stock_light: ['Light Stock', 'More agility when moving and aiming, but less recoil control.'],
  stock_tactical: ['Tactical Stock', 'Faster weapon swap and sprint recovery. Slightly slower aiming.'],
  stock_stabilized: ['Stabilized Stock', 'Maximum recoil control. Heavy: slower movement, aiming and swapping.'],
  extra_laser: ['Laser Sight', 'Greatly reduces hip spread. The laser gives your position away and you aim more slowly.'],
  extra_flashlight: ['Tactical Light', 'Lights up dark areas and improves hip-fire reaction; the light gives you away.'],
  extra_rear_grip: ['Rear Grip', 'Faster weapon swap and sprint recovery at the cost of more vertical recoil.'],
};

export const PERKS_EN: Table = {
  runner: ['Runner', 'You can sprint 50% longer before tiring.'],
  light: ['Lightweight', 'You move 6% faster with any weapon.'],
  acrobat: ['Acrobat', 'You climb obstacles 40% faster.'],
  agility: ['Agility', 'You change between standing, crouching and prone 35% faster.'],
  steady: ['Steady', 'Reduces the recoil of every weapon by 20%.'],
  quick_hands: ['Quick Hands', 'You draw and swap weapons 35% faster.'],
  focus: ['Focus', 'Incoming hits throw your aim off 50% less.'],
  resupply: ['Resupply', 'You slowly regain reserve ammo (4% of a magazine per second).'],
  quiet: ['Quiet', 'Your footsteps, jumps, landings and slides are 70% quieter.'],
  static: ['Static', 'You resist 75% of electronic effects (EMP, jamming).'],
  engineer: ['Engineer', 'You detect nearby enemy equipment (mines, sensors, turrets) through walls.'],
  spectre: ['Spectre', 'You do not show up on enemy radars or recon pulses.'],
};

export const ABILITIES_EN: Table = {
  kinetic_boost: ['Kinetic Boost', 'Multiplies your movement speed by 1.3 for 4 seconds.'],
  recon_pulse: ['Recon Pulse', 'Reveals enemies within 25 m for 2.5 seconds, even through walls.'],
  barrier: ['Deployable Barrier', 'Deploys a 2.4 x 1.6 x 0.25 m cover with 300 health for 20 seconds.'],
  med_station: ['Med Station', 'Heals allies within 5 m for 20 HP/s for 8 seconds.'],
  armor_plate: ['Armor Plate', 'You gain +40 armor for 15 seconds. Armor absorbs damage before health.'],
  supply_box: ['Supply Box', 'Places a box for 30 seconds that refills the ammo and equipment of whoever uses it.'],
  holo_decoy: ['Holographic Decoy', 'Launches a hologram that walks and fires blanks for 8 seconds to distract the enemy.'],
  jammer: ['Jammer', 'Disables enemy equipment and radar within 15 m for 6 seconds.'],
};

export const STREAKS_EN: Table = {
  recon_radar: ['Recon Radar', 'Every pulse marks where each enemy is on the minimap. The dot fades until the next one.'],
  supply_drop: ['Supply Drop', 'Drops a capsule on your position with ammo and equipment for the team.'],
  radar_jammer: ['Radar Jammer', 'Enemy radars and minimaps show only noise for 20 seconds.'],
  scout_drone: ['Scout Drone', 'Surveillance drone that marks enemies within 35 m. It can be shot down.'],
  auto_turret: ['Auto Turret', 'Places a turret that fires at enemies in its cone of vision for 45 seconds.'],
  precision_strike: ['Precision Strike', 'Mark a point on the tactical map: three artillery impacts after a short delay.'],
  combat_drone: ['Combat Drone', 'Armed drone that patrols and attacks visible enemies for 35 seconds.'],
  advanced_radar: ['Advanced Radar', 'Pulses twice as often, and each dot shows where the enemy is looking.'],
  gunship: ['Gunship', 'An aircraft circles the marked area and attacks enemies for 30 seconds.'],
  emp_storm: ['EMP Storm', 'Disables enemy equipment, streaks, radars and electronic sights for 15 seconds.'],
};

export const EQUIPMENT_EN: Table = {
  frag: ['Frag Grenade', 'Explodes after 3 s. Lethal at the center, damage falls off towards the edge.'],
  sticky: ['Sticky Explosive', 'Sticks to surfaces and players. Explodes after 2.5 s.'],
  prox_mine: ['Proximity Mine', 'Arms in 1.2 s and detonates when an enemy enters its trigger radius.'],
  remote_charge: ['Remote Charge', 'Place it and detonate it whenever you want. Destroyed when you die.'],
  incendiary: ['Incendiary Grenade', 'Creates a pool of fire for 6 s: initial damage and continuous burns.'],
  smoke: ['Smoke Grenade', '12 s smoke screen that blocks vision.'],
  flash: ['Flashbang', 'Blinds anyone facing it for up to 3 s. It affects the thrower too.'],
  stun: ['Stun Grenade', 'Halves speed and distorts aim for 3.5 s.'],
  emp: ['EMP Grenade', 'Disables equipment, electronic sights and radar in its radius for 5 s.'],
  motion_sensor: ['Motion Sensor', 'Detects moving enemies within 14 m and marks them for your team.'],
  decoy: ['Sound Decoy', 'Imitates footsteps and gunfire for 8 s and shows on the enemy radar as a player.'],
};

export const MODES_EN: Table = {
  tdm: ['Team Deathmatch', 'Two teams face off. The first to 75 kills wins, or whoever has the most after 10 minutes.'],
  ffa: ['Free for All', 'Every player for themselves. The first to 30 kills wins.'],
  dom: ['Domination', 'Capture and hold three zones. Each one you control adds points periodically, up to 200.'],
  hardpoint: ['Hardpoint', 'A single active zone that rotates every 60 seconds. Hold it to score up to 250 points.'],
  sd: ['Tactical Elimination', 'No respawns within a round. Plant or defuse the device. The first to 6 rounds wins; sides are swapped.'],
  kc: ['Kill Confirmed', 'The fallen drop tags. Pick up enemy tags to confirm and allied tags to deny. 65 confirmations win.'],
  gun: ['Gun Game', 'Every kill gives you the next weapon. Complete the whole weapon ladder to win.'],
  snipers: ['Snipers', 'Sniper rifles only (and a backup pistol). Range, patience and a steady hand.'],
  duel: ['1v1 Duel', 'One on one in a small area. Best of 9 rounds; equal loadouts optional.'],
  training: ['Training', 'Practice against bots. Does not count towards competitive statistics.'],
};

export const MUTATORS_EN: Table = {
  low_gravity: ['Low Gravity', 'Gravity is halved: long, floating jumps.'],
  speed_boost: ['Speed Boost', 'Everyone moves 25% faster.'],
  pistols_only: ['Pistols Only', 'Pistols and nothing else. No primary weapon.'],
  snipers_only: ['Snipers Only', 'Sniper rifles and a backup pistol only.'],
  infinite_ammo: ['Infinite Ammo', 'Magazines never run out.'],
  reduced_health: ['Reduced Health', 'Maximum health of 50.'],
  one_shot: ['One Shot, One Kill', 'Any hit eliminates.'],
  no_radar: ['No Radar', 'The minimap does not show enemies.'],
  no_abilities: ['No Abilities', 'Abilities are disabled.'],
  no_streaks: ['No Streaks', 'Killstreaks are disabled.'],
};

export const MEDALS_EN: Table = {
  first_blood: ['First Blood', 'Get the first kill of the match.'],
  double_kill: ['Double Kill', 'Eliminate 2 enemies less than 4 s apart.'],
  triple_kill: ['Triple Kill', 'Eliminate 3 enemies less than 4 s apart.'],
  multi_kill: ['Multi Kill', 'Eliminate 4 or more enemies in quick succession.'],
  headshot: ['Headshot', 'Eliminate an enemy with a shot to the head.'],
  longshot: ['Longshot', 'Eliminate an enemy more than 40 m away.'],
  revenge: ['Revenge', 'Eliminate whoever eliminated you in your previous life.'],
  rescue: ['Rescue', 'Eliminate an enemy who was about to eliminate an ally.'],
  objective_defense: ['Objective Defense', 'Eliminate an enemy attacking your objective.'],
  decisive_capture: ['Decisive Capture', 'Capture, plant or defuse the objective that changes the lead or decides the round.'],
  streak_5: ['5 Streak', 'Get 5 kills without dying.'],
  streak_10: ['10 Streak', 'Get 10 kills without dying.'],
  streak_15: ['15 Streak', 'Get 15 kills without dying.'],
  streak_20: ['20 Streak', 'Get 20 kills without dying.'],
  last_bullet: ['Last Bullet', 'Eliminate an enemy with the last bullet in the magazine.'],
};

export const OPERATORS_EN: Table = {
  tactical_black: ['Tactical Black', 'Dark gear for night operations.'],
  urban: ['Urban', 'Gray camouflage for city combat.'],
  desert: ['Desert', 'Sand tones for open ground.'],
  arctic: ['Arctic', 'Whites and grays for snow and cold.'],
  forest: ['Forest', 'Greens and browns for dense vegetation.'],
  industrial: ['Industrial', 'Security armor with warning details.'],
  tech: ['Tech', 'Experimental suit with an integrated visor.'],
  elite: ['Elite', 'Gear of the highest-ranking units.'],
};

export const CAMOS_EN: Table = {
  matte_black: ['Matte Black'], snow_white: ['White'], gunmetal: ['Gunmetal'], desert: ['Desert'], woodland: ['Woodland'], digital: ['Digital'],
  carbon: ['Carbon'], dark_red: ['Dark Red'], deep_blue: ['Blue'], gold: ['Gold'], platinum: ['Platinum'], obsidian: ['Obsidian'],
  iridescent: ['Iridescent'], pulse: ['Pulse (animated)'],
};

export const EMBLEMS_EN: Table = {
  emblem_chevron: ['Chevron'], emblem_circle_dot: ['Dot'], emblem_shield_plain: ['Shield'], emblem_diamond_bolt: ['Bolt'], emblem_star_basic: ['Star'],
  emblem_hex_crosshair: ['Reticle'], emblem_triangle_warn: ['Warning'], emblem_square_skull: ['Skull'], emblem_circle_wing: ['Wing'],
  emblem_shield_flame: ['Flame'], emblem_diamond_eye: ['Eye'], emblem_hex_claw: ['Claw'], emblem_star_target: ['Target'], emblem_circle_wave: ['Wave'],
  emblem_chevron_arrow: ['Advance'], emblem_triangle_eye: ['Lookout'], emblem_shield_crown: ['Crown'], emblem_square_bolt: ['Discharge'],
  emblem_hex_skull: ['Cranium'], emblem_diamond_crown: ['Royalty'], emblem_star_flame: ['Supernova'], emblem_circle_crosshair: ['Sniper'],
  emblem_prestige_1: ['Prestige I'], emblem_prestige_5: ['Prestige V'],
};

/** Tarjetas: [nombre, título que se muestra bajo el jugador]. */
export const CARDS_EN: Table = {
  card_default: ['Standard Issue', 'RECRUIT'], card_olive_stripes: ['Olive Stripes', 'ON THE FRONT'], card_steel_grid: ['Steel Grid', 'PRECISION'],
  card_desert_dots: ['Sand', 'OPERATOR'], card_night_chevrons: ['Night', 'WITHOUT A TRACE'], card_crimson_hex: ['Crimson', 'AGGRESSIVE'],
  card_arctic_noise: ['Arctic', 'COLD BLOOD'], card_tech_grid: ['Circuit', 'SYSTEM ACTIVE'], card_violet_chevrons: ['Violet', 'GHOST'],
  card_gold_hex: ['Golden', 'VETERAN'], card_obsidian: ['Obsidian', 'ELITE'], card_platinum: ['Platinum', 'LEGEND'],
};

export const GLOVES_EN: Table = { standard: ['Standard'], tan: ['Sand'], olive: ['Olive'], white: ['White'], tech: ['Tech'], gold: ['Gold'] };

export const CLASSES_EN: Table = {
  default_assault: ['Assault'], default_scout: ['Scout'], default_sniper: ['Sniper'], default_support: ['Support'], default_specialist: ['Specialist'],
};

export const CHALLENGES_EN: Table = {
  perm_headshots_25: ['Fine Aim', 'Get 25 headshot kills.'],
  perm_headshots_250: ['Headhunter', 'Get 250 headshot kills.'],
  perm_wins_5: ['First Victories', 'Win 5 matches.'],
  perm_wins_25: ['War Veteran', 'Win 25 matches.'],
  perm_captures_20: ['Conqueror', 'Capture 20 objectives.'],
  perm_captures_100: ['Lord of the Zone', 'Capture 100 objectives.'],
  perm_streak_10: ['Unstoppable', 'Get 10 kills without dying.'],
  perm_streak_15: ['Untouchable', 'Get 15 kills without dying.'],
  perm_classes_5: ['Versatile', 'Complete matches with 5 different classes.'],
  perm_kills_1000: ['A Thousand Kills', 'Get 1000 kills.'],
  perm_assists_100: ['Team Player', 'Get 100 assists.'],
  perm_streaks_25: ['Air Support', 'Activate 25 streaks.'],
  perm_abilities_50: ['Ability Master', 'Activate 50 abilities.'],
  perm_damage_100k: ['Accumulated Damage', 'Deal 100,000 damage.'],
  perm_longshots_50: ['Eagle Eye', 'Get 50 kills from more than 40 m.'],
  perm_medals_100: ['Medal Collector', 'Earn 100 medals.'],
  perm_matches_50: ['Perseverance', 'Complete 50 matches.'],
  perm_defends_50: ['Holding the Line', 'Defend objectives 50 times.'],
  perm_plants_20: ['Demolitions Expert', 'Plant the device 20 times.'],
  perm_defuses_20: ['Bomb Technician', 'Defuse the device 20 times.'],
};
/** Desafíos permanentes de arma, por métrica. */
export const WEAPON_CHALLENGES_EN: Table = {
  weapon_kills: ['Mastery: {w}', 'Get {n} kills with {w}.'],
  weapon_headshots: ['Precision: {w}', 'Get {n} headshot kills with {w}.'],
};
/** Plantillas de los desafíos diarios y semanales, por métrica. */
export const DAILY_EN: Table = {
  kills: ['The Hunt', 'Get {n} kills.'], headshots: ['Cool Head', 'Get {n} headshot kills.'], assists: ['Support', 'Get {n} assists.'],
  captures: ['Taking Control', 'Capture {n} objectives.'], longshots: ['Long Range', 'Get {n} kills from more than 40 m.'],
  streaks_used: ['Calling for Support', 'Activate {n} streaks.'], abilities_used: ['Skillful', 'Activate {n} abilities.'],
  damage: ['Suppressing Fire', 'Deal {n} damage.'], wins: ['Victory', 'Win {n} matches.'], matches: ['Present', 'Complete {n} matches.'],
  medals: ['Decorated', 'Earn {n} medals.'], killstreak_max: ['Relentless', 'Get {n} kills without dying.'], weapon_kills: ['Weapon Training', 'Get {n} kills with {w}.'],
};
export const WEEKLY_EN: Table = {
  kills: ['Hunting Week', 'Get {n} kills.'], headshots: ['Precision Week', 'Get {n} headshot kills.'], wins: ['Winning Week', 'Win {n} matches.'],
  captures: ['Expanding Front', 'Capture {n} objectives.'], damage: ['Sustained Damage', 'Deal {n} damage.'], matches: ['Active Duty', 'Complete {n} matches.'],
  medals: ['Medal Rain', 'Earn {n} medals.'], classes_used: ['Adaptable', 'Complete matches with {n} different classes.'],
  killstreak_max: ['Legendary Streak', 'Get {n} kills without dying.'], weapon_kills: ['Weekly Specialist', 'Get {n} kills with {w}.'],
  assists: ['Constant Support', 'Get {n} assists.'], streaks_used: ['Air Superiority', 'Activate {n} streaks.'],
};

export const MAPS_EN: Table = {
  foundry: ['FOUNDRY', 'Metalworks at dusk. A central casting hall with a furnace and mezzanine, a container yard to the west and a rolling line with walkways to the east. Close, fast combat.'],
  skyline: ['SKYLINE', 'Rooftops of a near-future city at blue hour. Bridges between buildings, glass offices and towers at several heights. Falling to the street is deadly.'],
  whiteout: ['WHITEOUT', 'Research station in the middle of a blizzard. Indoor labs, a snowy yard with reduced visibility and maintenance tunnels under the ice that cross the map.'],
  terminal09: ['TERMINAL 09', 'Abandoned high-tech railway terminal. Trains stopped between platforms, service corridors and upper walkways under a steel roof. Very fast combat.'],
  mirage: ['MIRAGE', 'Brutalist research complex in the desert. Open courtyards, satellite dishes, abandoned vehicles and underground galleries under a relentless sun.'],
  blackcurrent: ['BLACK CURRENT', 'Offshore oil rig during a night storm. Decks at three heights, control rooms, industrial corridors and a helipad. Falling into the sea is deadly.'],
  range: ['FIRING RANGE', 'Enclosed range with a firing line, lanes marked at 10, 25, 50 and 75 m, cover, and fixed and moving targets.'],
};

/** Errores de `validateLoadout`: [español, inglés]. Los nombres propios llegan ya traducidos. */
const SLOT: Readonly<Record<string, string>> = { primaria: 'primary', secundaria: 'secondary', letal: 'lethal', táctico: 'tactical' };
const s = (k: string | undefined): string => SLOT[k ?? ''] ?? k ?? '';
export const LOADOUT_ERRORS_EN: ReadonlyArray<readonly [RegExp, (m: RegExpMatchArray) => string]> = [
  [/^Presupuesto excedido: (.+)$/, (m) => `Budget exceeded: ${m[1]}`],
  [/^(.+) no está desbloquead[oa] para (.+)$/, (m) => `${m[1]} is not unlocked for ${m[2]}`],
  [/^Camuflaje (.+) no desbloqueado para (.+)$/, (m) => `Camo ${m[1]} is not unlocked for ${m[2]}`],
  [/^(.+) no está desbloquead[oa]$/, (m) => `${m[1]} is not unlocked`],
  [/^(.+) no está permitida en este modo$/, (m) => `${m[1]} is not allowed in this mode`],
  [/^(.+) no puede ir en la ranura (.+)$/, (m) => `${m[1]} does not fit the ${s(m[2])} slot`],
  [/^Arma (\S+) ausente$/, (m) => `Missing ${s(m[1])} weapon`],
  [/^Arma (\S+) desconocida: (.+)$/, (m) => `Unknown ${s(m[1])} weapon: ${m[2]}`],
  [/^Accesorios inválidos en (.+)$/, (m) => `Invalid attachments on ${m[1]}`],
  [/^(.+): máximo (\d+) accesorios$/, (m) => `${m[1]}: ${m[2]} attachments at most`],
  [/^(.+): accesorio desconocido (.+)$/, (m) => `${m[1]}: unknown attachment ${m[2]}`],
  [/^(.+): accesorio repetido (.+)$/, (m) => `${m[1]}: repeated attachment ${m[2]}`],
  [/^(.+): dos accesorios en la ranura (.+)$/, (m) => `${m[1]}: two attachments in the ${m[2]} slot`],
  [/^(.+) no es compatible con (.+)$/, (m) => `${m[1]} is not compatible with ${m[2]}`],
  [/^(.+): camuflaje desconocido (.+)$/, (m) => `${m[1]}: unknown camo ${m[2]}`],
  [/^Clase inválida$/, () => 'Invalid class'],
  [/^Identificador de clase inválido$/, () => 'Invalid class identifier'],
  [/^Nombre de clase inválido \((.+) caracteres\)$/, (m) => `Invalid class name (${m[1]} characters)`],
  [/^Equipamiento (\S+) desconocido: (.+)$/, (m) => `Unknown ${s(m[1])} equipment: ${m[2]}`],
  [/^(.+) no es equipamiento (\S+)$/, (m) => `${m[1]} is not ${s(m[2])} equipment`],
  [/^Se requieren 3 ranuras de ventaja$/, () => '3 perk slots are required'],
  [/^Se requieren 3 ranuras de racha$/, () => '3 streak slots are required'],
  [/^Ventaja desconocida: (.+)$/, (m) => `Unknown perk: ${m[1]}`],
  [/^(.+) pertenece a la categoría (\d), no a la (\d)$/, (m) => `${m[1]} belongs to category ${m[2]}, not ${m[3]}`],
  [/^Habilidad desconocida: (.+)$/, (m) => `Unknown ability: ${m[1]}`],
  [/^Racha desconocida: (.+)$/, (m) => `Unknown streak: ${m[1]}`],
  [/^Racha repetida: (.+)$/, (m) => `Repeated streak: ${m[1]}`],
];
