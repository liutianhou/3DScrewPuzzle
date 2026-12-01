import { SCREW_COLORS } from '../game/palette';
import type { ScrewColorId } from '../game/types';

interface ColorEmblemProps {
  color: ScrewColorId;
  size?: number;
  className?: string;
}

/** Crisp geometric emblem for color-blind accessibility across toolboxes and screw caps */
export function ColorEmblem({ color, size = 12, className = '' }: ColorEmblemProps) {
  const { emblem } = SCREW_COLORS[color];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      {emblem === 'circle' && <circle cx="8" cy="8" r="5.5" />}
      {emblem === 'square' && <rect x="3" y="3" width="10" height="10" rx="1.8" />}
      {emblem === 'triangle' && <polygon points="8,2 14.5,13.5 1.5,13.5" />}
      {emblem === 'diamond' && <polygon points="8,1.5 14.5,8 8,14.5 1.5,8" />}
      {emblem === 'star' && (
        <polygon points="8,1.4 9.9,5.6 14.5,6.1 11,9.2 12,13.8 8,11.4 4,13.8 5,9.2 1.5,6.1 6.1,5.6" />
      )}
      {emblem === 'hex' && <polygon points="8,1.5 13.6,4.75 13.6,11.25 8,14.5 2.4,11.25 2.4,4.75" />}
    </svg>
  );
}

interface ScrewCapIconProps {
  color: ScrewColorId;
  size?: number;
}

/** Tactile top-down Phillips screw head icon matching the 3D anodized screws */
export function ScrewCapIcon({ color, size = 24 }: ScrewCapIconProps) {
  const theme = SCREW_COLORS[color];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-label={`${theme.label}螺丝`}
      className="shrink-0"
    >
      {/* Outer anodized collar */}
      <circle cx="14" cy="14" r="13" fill={theme.darkHex} />
      {/* Domed colored screw cap */}
      <circle cx="14" cy="14" r="10.8" fill={theme.hex} />
      {/* Top specular arc */}
      <path
        d="M 6.5 10.5 A 8.5 8.5 0 0 1 21.5 10.5"
        fill="none"
        stroke={theme.rimHex}
        strokeWidth="2.1"
        strokeLinecap="round"
        opacity="0.8"
      />
      {/* Phillips '+' cross slot */}
      <rect x="8.2" y="12.3" width="11.6" height="3.4" rx="1.2" fill="#1E293B" opacity="0.88" />
      <rect x="12.3" y="8.2" width="3.4" height="11.6" rx="1.2" fill="#1E293B" opacity="0.88" />
    </svg>
  );
}
