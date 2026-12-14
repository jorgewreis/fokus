// A raiz do pacote fokus-styles exporta só CSS; app/layout.tsx o importa pelo efeito colateral.
// O TypeScript 7 passa a exigir uma declaração para importações assim (TS2882).
declare module 'fokus-styles';
