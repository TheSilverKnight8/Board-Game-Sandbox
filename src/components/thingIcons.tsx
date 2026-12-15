import type { LucideIcon } from 'lucide-react';
import {
  BrickWall,
  Circle,
  CircleDot,
  Coins,
  Dices,
  Droplet,
  Fish,
  Flame,
  Gem,
  Heart,
  Hexagon,
  Leaf,
  Moon,
  Mountain,
  Puzzle,
  RectangleVertical,
  Shield,
  Square,
  Star,
  Sun,
  Sword,
  Trees,
  Triangle,
  Wheat,
  Zap,
} from 'lucide-react';

/** The built-in icons a resource can take, by their Lucide names (`RESOURCE_ICONS`). */
export const RESOURCE_ICON: Record<string, LucideIcon> = {
  coins: Coins,
  gem: Gem,
  wheat: Wheat,
  trees: Trees,
  'brick-wall': BrickWall,
  mountain: Mountain,
  droplet: Droplet,
  flame: Flame,
  zap: Zap,
  heart: Heart,
  star: Star,
  shield: Shield,
  sword: Sword,
  leaf: Leaf,
  fish: Fish,
  sun: Sun,
  moon: Moon,
  circle: Circle,
  square: Square,
  triangle: Triangle,
};

const KIND_ICON: Record<string, LucideIcon> = {
  'kind.card': RectangleVertical,
  'kind.piece': CircleDot,
  'kind.token': Circle,
  'kind.die': Dices,
  'kind.tile': Hexagon,
};

/** The tree's icon for a kind: its own for the built-in kinds, a puzzle piece for kinds of one's own. */
export function kindIcon(kind: string): LucideIcon {
  return KIND_ICON[kind] ?? Puzzle;
}
