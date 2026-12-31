import type { RoadType } from './types';

export interface RoadClass {
  name: string; desc: string;
  /** km/h */ v: number; laneW: number; median: number; shoulder: number; sidewalk: number;
  barrier: boolean; rank: number; maxLanes: number;
  /** mln zł za metr pasa i stały koszt metra drogi */ perLane: number; base: number;
}

export const ROADS: Record<RoadType, RoadClass> = {
  ulica: { name: 'Ulica', desc: 'Miejska, z chodnikami. 50 km/h', v: 50, laneW: 3.25, median: 0, shoulder: 0.35, sidewalk: 2.4, barrier: false, rank: 1, maxLanes: 4, perLane: 0.004, base: 0.003 },
  aleja: { name: 'Aleja', desc: 'Miejska z pasem zieleni. 60 km/h', v: 60, laneW: 3.25, median: 3, shoulder: 0.35, sidewalk: 2.4, barrier: false, rank: 2, maxLanes: 5, perLane: 0.0045, base: 0.005 },
  krajowa: { name: 'Droga krajowa', desc: 'Z poboczem, bez chodników. 80 km/h', v: 80, laneW: 3.5, median: 0, shoulder: 1.3, sidewalk: 0, barrier: false, rank: 2, maxLanes: 3, perLane: 0.0045, base: 0.004 },
  lacznica: { name: 'Łącznica', desc: 'Wjazdy i zjazdy na węzłach. 60 km/h', v: 60, laneW: 3.75, median: 0, shoulder: 1, sidewalk: 0, barrier: false, rank: 1, maxLanes: 3, perLane: 0.005, base: 0.003 },
  ekspres: { name: 'Droga ekspresowa', desc: 'Bariera pośrodku, zjazdy tylko w prawo. 120 km/h', v: 120, laneW: 3.5, median: 4, shoulder: 2.2, sidewalk: 0, barrier: true, rank: 4, maxLanes: 5, perLane: 0.007, base: 0.01 },
};

export const COST = {
  /** mnożnik metra na wiadukcie */ bridge: 5,
  /** mnożnik metra na nasypie */ bank: 1.8,
  signals: 0.6,
  ringBase: 0.5,
  /** separatory i oznakowanie ronda turbinowego */ turbo: 0.3,
};

/** od tej wysokości droga biegnie na estakadzie, niżej na nasypie */
export const BRIDGE_H = 2.6;
/** minimalna różnica poziomów dla przejazdu pod drogą */
export const CLEARANCE = 5;
export const MAX_GRADE = 0.12;
