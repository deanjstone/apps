import type { CircuitId } from "../domain/types.ts";

const collator = new Intl.Collator("en-AU", { numeric: true, sensitivity: "base" });

/** Circuits A to Z by the name shown on screen; ignores case, and "2" sorts before "10". */
export const sortCircuitsByLabel = (ids: readonly CircuitId[], labels: Record<CircuitId, string>): CircuitId[] =>
  [...ids].sort((a, b) => collator.compare(labels[a], labels[b]));
