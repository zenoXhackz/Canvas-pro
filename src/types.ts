export type Tool = 'brush' | 'eraser' | 'fill' | 'move';
export type BlendingMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';
export type BrushType = 'hard' | 'soft' | 'airbrush';

export interface Point {
  x: number;
  y: number;
}

export interface Line {
  tool: Tool;
  points: number[];
  color: string;
  size: number;
  opacity: number;
  flow: number;
  brushType: BrushType;
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendingMode: BlendingMode;
  lines: Line[];
}

export interface CanvasState {
  layers: Layer[];
  activeLayerId: string;
}

export interface Drawing {
  id: string;
  userId: string;
  name: string;
  layers: Layer[];
  lastModified: number;
}
