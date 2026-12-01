import { Color } from 'cc';
import type { ScrewColorId } from './types';

export interface ScrewColorTheme {
  id: ScrewColorId;
  label: string;
  hex: string;
  darkHex: string;
  lightHex: string;
  emblemChar: string;
}

export const SCREW_COLORS: Record<ScrewColorId, ScrewColorTheme> = {
  red: {
    id: 'red',
    label: '玫红',
    hex: '#E63956',
    darkHex: '#A61D36',
    lightHex: '#FFE3E8',
    emblemChar: '●',
  },
  blue: {
    id: 'blue',
    label: '钴蓝',
    hex: '#2563EB',
    darkHex: '#1740A6',
    lightHex: '#DBEAFE',
    emblemChar: '■',
  },
  yellow: {
    id: 'yellow',
    label: '琥珀',
    hex: '#F59E0B',
    darkHex: '#B46906',
    lightHex: '#FEF3C7',
    emblemChar: '▲',
  },
  green: {
    id: 'green',
    label: '翠绿',
    hex: '#10B981',
    darkHex: '#047857',
    lightHex: '#D1FAE5',
    emblemChar: '◆',
  },
  purple: {
    id: 'purple',
    label: '紫罗兰',
    hex: '#7C3AED',
    darkHex: '#511FB5',
    lightHex: '#EDE9FE',
    emblemChar: '★',
  },
  orange: {
    id: 'orange',
    label: '暖橙',
    hex: '#F97316',
    darkHex: '#B84708',
    lightHex: '#FFEDD5',
    emblemChar: '⬢',
  },
};

export const SCREW_COLOR_LIST: ScrewColorId[] = [
  'red',
  'blue',
  'yellow',
  'green',
  'purple',
  'orange',
];

export const STUDIO_PLATE_COLORS = {
  frostWhite: '#F1F5F9',
  iceBlue: '#BAE6FD',
  mintGlass: '#A7F3D0',
  peachGlass: '#FED7AA',
  lavenderGlass: '#DDD6FE',
  roseGlass: '#FECDD3',
  amberGlass: '#FDE68A',
  slateAnodized: '#64748B',
  steelMatte: '#CBD5E1',
  warmOak: '#D6A77A',
  walnutWood: '#9A6B46',
  terracotta: '#E07A5F',
  sageMatte: '#81B29A',
  navyMatte: '#3D5A80',
  coralMatte: '#EE6C4D',
  creamMatte: '#F4F1DE',
};

export function hexToColor(hex: string, alpha = 255): Color {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return new Color(r, g, b, alpha);
}
