import type { SignDesign } from './sign';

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
  /** rondo turbinowe: tu zaczyna się nowy pas wewnętrzny (brak = dobór automatyczny) */ shift?: boolean;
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
  /** łącznica: długość pasa wyłączania lub włączania na drodze głównej przy końcu a / b, w metrach */ auxA?: number; auxB?: number;
  /** tylko w sieci do obliczeń: odcinek narysowany przez gracza i liczba pasów dodatkowych w każdym kierunku */ src?: number; auxF?: number; auxR?: number;
}

export interface Ring { id: number; x: number; z: number; h: number; r: number; /** pasy spiralne z separatorami */ turbo?: boolean }

export interface Prop { id: number; kind: string; x: number; z: number; rot: number; k: number; h?: number; locked?: boolean; /** znak zaprojektowany przez gracza */ sign?: SignDesign }

export interface NetData { v: 1; next: number; nodes: RNode[]; segs: Seg[]; rings: Ring[]; props: Prop[] }

export interface Plot { x0: number; z0: number; x1: number; z1: number }

export interface RoadSpec { type: RoadType; f: number; r: number }
