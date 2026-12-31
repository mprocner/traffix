import type { Network } from '../core/network';
import type { Plot, RoadSpec, RoadType } from '../core/types';

export type ToolId = 'select' | 'road' | 'ring' | 'turbo' | 'junction' | 'signals' | 'signs' | 'lanes' | 'height' | 'props' | 'bulldoze';

export interface Portal { name: string; x: number; z: number; /** kierunek do środka działki */ dx: number; dz: number; spec: RoadSpec; h?: number; sign?: string }
export interface Level {
  id: string; name: string; brief: string; tips: string[];
  plot: Plot; /** mln zł */ budget: number; /** poj./h do zaliczenia */ need: number;
  /** druga gwiazdka: wynik */ fast: number; /** trzecia gwiazdka: koszt nie większy niż */ thrift: number;
  portals: Portal[]; demand: [from: string, to: string, q: number][]; heavy: number;
  roads: RoadType[]; tools: ToolId[]; maxH: number; maxLanes: number;
  unlocks: string;
  props?: [kind: string, x: number, z: number, rot?: number][];
  /** przeszkody ustawione na stałe */ setup?: (n: Network) => void;
  solve: (n: Network, at: (name: string) => { x: number; z: number; h: number }) => void;
}
