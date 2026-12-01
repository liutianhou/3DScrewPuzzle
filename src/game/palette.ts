import type { ScrewColorId } from './types';

export interface ScrewColorTheme {
  id: ScrewColorId;
  label: string;
  hex: string;
  threeHex: number;
  darkHex: string;
  lightHex: string;
  rimHex: string;
  /** Accessible geometric emblem key for color-blind clarity */
  emblem: 'circle' | 'triangle' | 'square' | 'diamond' | 'star' | 'hex';
}

export const SCREW_COLORS: Record<ScrewColorId, ScrewColorTheme> = {
  red: {
    id: 'red',
    label: '玫红',
    hex: '#E63956',
    threeHex: 0xe63956,
    darkHex: '#A61D36',
    lightHex: '#FFE3E8',
    rimHex: '#FF758C',
    emblem: 'circle',
  },
  blue: {
    id: 'blue',
    label: '钴蓝',
    hex: '#2563EB',
    threeHex: 0x2563eb,
    darkHex: '#1740A6',
    lightHex: '#DBEAFE',
    rimHex: '#60A5FA',
    emblem: 'square',
  },
  yellow: {
    id: 'yellow',
    label: '琥珀',
    hex: '#F59E0B',
    threeHex: 0xf59e0b,
    darkHex: '#B46906',
    lightHex: '#FEF3C7',
    rimHex: '#FCD34D',
    emblem: 'triangle',
  },
  green: {
    id: 'green',
    label: '翠绿',
    hex: '#10B981',
    threeHex: 0x10b981,
    darkHex: '#047857',
    lightHex: '#D1FAE5',
    rimHex: '#34D399',
    emblem: 'diamond',
  },
  purple: {
    id: 'purple',
    label: '紫罗兰',
    hex: '#7C3AED',
    threeHex: 0x7c3aed,
    darkHex: '#511FB5',
    lightHex: '#EDE9FE',
    rimHex: '#A78BFA',
    emblem: 'star',
  },
  orange: {
    id: 'orange',
    label: '暖橙',
    hex: '#F97316',
    threeHex: 0xf97316,
    darkHex: '#B84708',
    lightHex: '#FFEDD5',
    rimHex: '#FB923C',
    emblem: 'hex',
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

/** Curated sunlit studio acrylic/anodized plate palette */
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
