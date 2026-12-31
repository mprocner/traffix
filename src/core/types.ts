export type RoadType = 'ulica' | 'aleja' | 'krajowa' | 'lacznica' | 'ekspres';
export type Sign = 'auto' | 'prio' | 'yield' | 'stop';
export const L = 1, S = 2, R = 4;
export type Turn = 1 | 2 | 4;

export interface Bend { x: number; z: number; h: number; /** promień w metrach, 0 = automatyczny */ r: number }

export interface Phase { g: number; /** ruchy `${segId}:${Turn}` mające zielone */ mv: string[] }
export interface Program { phases: Phase[]; y: number; ar: number; off: number; act: boolean; /** podpis ramion, dla których program powstał */ key: string }

export interface RNode {
  id: number; x: number; z: number; h: number;
  signals?: boolean; prog?: Program;
  /** promień wyokrąglenia narożników */ cr?: number;
  /** nazwa wlotu/wylotu na granicy działki */ portal?: string;
  locked?: boolean;
}

export interface Seg {
  id: number; a: number; b: number; bends: Bend[];
  type: RoadType;
  /** maski strzałek pasów w kierunku a→b, od osi jezdni do krawędzi; 0 = automatycznie */ f: number[];
  /** jw. w kierunku b→a */ r: number[];
  signA: Sign; signB: Sign;
  /** ograniczenie prędkości km/h, 0 = domyślne */ v: number;
  ring?: number;
  locked?: boolean;
}

export interface Ring { id: number; x: number; z: number; h: number; r: number }

export interface Prop { id: number; kind: string; x: number; z: number; rot: number; k: number; h?: number; locked?: boolean }

export interface NetData { v: 1; next: number; nodes: RNode[]; segs: Seg[]; rings: Ring[]; props: Prop[] }

export interface Plot { x0: number; z0: number; x1: number; z1: number }

export interface RoadSpec { type: RoadType; f: number; r: number }
