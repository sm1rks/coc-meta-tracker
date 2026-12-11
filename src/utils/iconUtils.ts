const base = (import.meta.env && import.meta.env.BASE_URL) || '/';
export const basePath = base.endsWith('/') ? base : base + '/';

export const getHeroIcon = (name: string) => `${basePath}icons/Icon_HV_Hero_${name.replace(/\s+/g, '')}.webp`;
export const getEqIcon = (str: string) => `${basePath}icons/Icon_HV_Equipment_${str.replace(/\s+/g, '')}.webp`;
export const getPetIcon = (name: string) => `${basePath}icons/Icon_HV_Hero_Pets_${name.replace(/\s+/g, '_')}.webp`;
export const getSuperTroopIcon = (name: string) => `${basePath}icons/Icon_HV_${name.replace(/\s+/g, '_')}.webp`;
export const getSiegeMachineIcon = (name: string) => `${basePath}icons/Icon_HV_Siege_Machine_${name.replace(/ /g, '_')}.webp`;

// Standard troop and spell icon helpers
export const getTroopIcon = (name: string) => `${basePath}icons/Icon_HV_${name.replace(/\s+/g, '_')}.webp`;
export const getSpellIcon = (name: string) => {
  const cleanName = name.replace(/\s*Spell$/, '').replace(/\s+/g, '_');
  return `${basePath}icons/Icon_HV_Spell_${cleanName}.webp`;
};

export const placeholderIcon = `${basePath}icons/placeholder.webp`;

const HEADER_ICONS = new Set([
  'Icon_HV_Battle.webp',
  'Icon_HV_Clan_Castle.webp',
  'Icon_HV_Spell_Factory.webp',
  'Icon_HV_Squad_Barracks.webp',
  'Siege_Machine_HV_Wall_Wrecker_3.webp',
  'placeholder.webp',
]);

export function getTargetIconSize(filename: string): number {
  if (filename === 'Icon_HV_Super_Troops.webp') return 128;
  if (HEADER_ICONS.has(filename)) return 96;
  if (filename.startsWith('Icon_HV_Hero_') && !filename.startsWith('Icon_HV_Hero_Pets_')) return 96;
  if (filename.startsWith('Icon_HV_Equipment_') && filename !== 'Icon_HV_Equipment_Fireball.webp') return 64;
  if (filename.startsWith('Icon_HV_Hero_Pets_')) return 64;
  return 80;
}

