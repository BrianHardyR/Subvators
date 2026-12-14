// The parts of dc.js 4 the dashboard uses. dc is loaded from its ES module source (so it shares the
// site's d3 7) and has no types of its own that fit d3 7, so these are written here.
declare module "dc/src/compat/d3v6.js";
declare module "dc/src/index.js" {
  type Key = string | number;
  type Datum = { key: Key; value: number };
  interface Axis {
    tickValues(v: Key[]): Axis;
    tickFormat(f: (v: never) => string): Axis;
    ticks(n: number): Axis;
  }
  interface Chart<T> {
    dimension(d: unknown): T;
    group(g: unknown): T;
    group(): { all(): readonly Datum[] };
    width(w: number): T;
    height(h: number): T;
    transitionDuration(ms: number): T;
    title(f: (d: Datum) => string): T;
    ordering(f: (d: Datum) => Key): T;
    keyAccessor(f: (d: Datum) => Key): T;
    valueAccessor(f: (d: Datum) => number): T;
    filterHandler(f: (dimension: unknown, filters: Key[]) => Key[]): T;
    filter(f: Key | Key[][] | null): T;
    filters(): Key[];
    filterAll(): T;
    render(): T;
    redraw(): T;
    on(event: string, f: (...args: unknown[]) => void): T;
    margins(m: { top: number; right: number; bottom: number; left: number }): T;
  }
  interface RowChart extends Chart<RowChart> {
    gap(n: number): RowChart;
    fixedBarHeight(n: number): RowChart;
    labelOffsetX(n: number): RowChart;
    x(scale: unknown): RowChart;
    elasticX(on: boolean): RowChart;
    label(f: (d: Datum) => string): RowChart;
    xAxis(): Axis;
  }
  interface BarChart extends Chart<BarChart> {
    x(scale: unknown): BarChart;
    xUnits(u: unknown): BarChart;
    brushOn(on: boolean): BarChart;
    elasticY(on: boolean): BarChart;
    barPadding(n: number): BarChart;
    outerPadding(n: number): BarChart;
    xAxis(): Axis;
    yAxis(): Axis;
  }
  interface PieChart extends Chart<PieChart> {
    colors(f: (k: Key) => string): PieChart;
    colorAccessor(f: (d: Datum) => Key): PieChart;
    renderLabel(on: boolean): PieChart;
    radius(n: number): PieChart;
    innerRadius(n: number): PieChart;
  }
  export const RowChart: new (parent: HTMLElement, group?: string) => RowChart;
  export const BarChart: new (parent: HTMLElement, group?: string) => BarChart;
  export const PieChart: new (parent: HTMLElement, group?: string) => PieChart;
  export const units: { ordinal: unknown };
  export function redrawAll(group?: string): void;
  export function renderAll(group?: string): void;
  export function deregisterChart(chart: unknown, group?: string): void;
}
