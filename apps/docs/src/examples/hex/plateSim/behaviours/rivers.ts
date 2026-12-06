import { createSedimentSpill } from "./sedimentSpill";
import { USUAL_EROSION } from "../constants";
import { elevationCpu } from "../crust";
import { createDrainage } from "./drainage";

/**
 * Stream-power erosion and conservative sediment routing. Heights and rock
 * inventories use the model's column unit; lengths and catchments use km
 * and km². The implicit downstream-first solve cannot cut below base level.
 * Its coefficient is a rate, not a fraction removed per cell or per step.
 */
export function createRivers(level: number) {
  const graph = createDrainage(level);
  const slots = (2 * 2 ** level + 1) ** 2;
  const spill = createSedimentSpill(slots, graph.cells.length, graph.neighbours);
  const height = new Float64Array(slots);
  const load = new Float64Array(slots);
  let tracedLoad: Float64Array | undefined;
  const queued = new Uint8Array(slots);
  const seaQueue: number[] = [];
  const surface = (slot: number, rest: Float32Array, crust: Float32Array, tag: Float32Array) => {
    const k = slot * 4;
    return elevationCpu(crust[k], crust[k + 3], rest[k + 2], tag[k + 3], tag[k]);
  };

  return {
    get bytes() {
      return (
        graph.bytes +
        spill.bytes +
        height.byteLength +
        load.byteLength +
        queued.byteLength +
        (tracedLoad?.byteLength ?? 0)
      );
    },
    /** Mutate only material columns, preserving plate coordinates and metadata. */
    erode(
      rest: Float32Array,
      crust: Float32Array,
      tag: Float32Array,
      years: number,
      rate: number,
      provenance?: Float32Array,
    ) {
      if (years <= 0 || rate <= 0) return { routeMilliseconds: 0, worn: 0, delivered: 0 };
      for (const slot of graph.cells) height[slot] = surface(slot, rest, crust, tag);
      const began = performance.now();
      const land = graph.route(height);
      const routeMilliseconds = performance.now() - began;
      load.fill(0);
      const trace = provenance ? (tracedLoad ??= new Float64Array(slots)) : undefined;
      trace?.fill(0);
      const removeTraced = (slot: number, reservoir: number, removed: number, column: number) => {
        if (!provenance || !trace) return;
        const k = slot * 4 + reservoir;
        const amount = removed * Math.min(1, Math.max(0, provenance[k] / Math.max(column, 1e-20)));
        provenance[k] -= amount;
        trace[slot] += amount;
      };
      queued.fill(0);
      seaQueue.length = 0;
      // Land lowered exactly to zero still belongs to this routing solve;
      // it must not also receive a second, marine deposition of its load.
      for (let j = 0; j < land; j++) queued[graph.order[j]] = 2;
      // K sqrt(A) S: K has units Myr^-1 for A in km² and slope in km/km.
      const erodibility = rate / USUAL_EROSION;
      const transportability = 20 * erodibility;
      // Bed incision acts over the channel, not the whole terrain cell.
      // Width = 0.01 sqrt(A) km; dividing its plan area by cell area makes
      // the conserved volume independent of how finely the channel is sampled.
      // Width coefficient and K are physical model calibrations.
      const drainagePower = (slot: number, next: number) => {
        const area = graph.areaKm2[slot];
        const length = graph.distanceKm(slot, next);
        const channelWidth = 0.01 * Math.sqrt(area);
        const fraction = Math.min(1, (channelWidth * length) / graph.cellAreaKm2);
        return Math.sqrt(area) * fraction;
      };
      let worn = 0;
      let delivered = 0;

      // Receivers have already been lowered when their tributaries are cut.
      for (let j = 0; j < land; j++) {
        const slot = graph.order[j];
        const next = graph.receiver[slot];
        if (next < 0) continue;
        const k = slot * 4;
        const base = Math.max(height[next], 0);
        const weight =
          (erodibility * drainagePower(slot, next) * years) / graph.distanceKm(slot, next);
        const cut = Math.max(0, ((height[slot] - base) * weight) / (1 + weight));
        let remaining = cut;
        const loose = Math.min(rest[k + 2], remaining);
        removeTraced(slot, 1, loose, rest[k + 2]);
        rest[k + 2] -= loose;
        remaining -= loose;
        const lava = Math.min(tag[k + 3], remaining);
        removeTraced(slot, 2, lava, tag[k + 3]);
        tag[k + 3] -= lava;
        remaining -= lava;
        const bedrock = Math.min(crust[k], remaining);
        removeTraced(slot, 0, bedrock, crust[k]);
        crust[k] -= bedrock;
        const removed = loose + lava + bedrock;
        load[slot] += removed;
        worn += removed;
        height[slot] = surface(slot, rest, crust, tag);
      }

      // A river entrains loose cover and its tributaries' load. Deposition
      // raises its bed and hence its carrying slope; solve those together.
      for (let j = land - 1; j >= 0; j--) {
        const slot = graph.order[j];
        const next = graph.receiver[slot];
        const k = slot * 4;
        const available = load[slot] + rest[k + 2];
        const fraction =
          provenance && trace ? (trace[slot] + provenance[k + 1]) / Math.max(available, 1e-20) : 0;
        if (trace) trace[slot] = 0;
        load[slot] = 0;
        rest[k + 2] = 0;
        const bed = surface(slot, rest, crust, tag);
        const base = next < 0 ? bed : Math.max(height[next], 0);
        const weight =
          next < 0
            ? 0
            : (transportability * drainagePower(slot, next) * years) / graph.distanceKm(slot, next);
        const deposited = Math.min(
          available,
          Math.max(0, (available - weight * (bed - base)) / (1 + weight)),
        );
        rest[k + 2] = deposited;
        if (provenance) provenance[k + 1] = deposited * fraction;
        height[slot] = surface(slot, rest, crust, tag);
        const carried = available - deposited;
        if (next >= 0 && carried > 0) {
          load[next] += carried;
          if (trace) trace[next] += carried * fraction;
          if (queued[next] !== 2) {
            delivered += carried;
            if (!queued[next]) {
              queued[next] = 1;
              seaQueue.push(next);
            }
          }
        }
      }

      // The land solve is finished. A coast that lost enough loose cover
      // to become submerged now provides marine accommodation as well.
      for (let j = 0; j < land; j++) queued[graph.order[j]] = 0;

      // Fill submerged accommodation, including the load's isostatic
      // depression. Once full, the delta advances into the lowest adjacent
      // water. A closed basin retains any excess; no material is discarded.
      for (let read = 0; read < seaQueue.length; read++) {
        const slot = seaQueue[read];
        queued[slot] = 0;
        const available = load[slot];
        const fraction = trace ? trace[slot] / Math.max(available, 1e-20) : 0;
        if (trace) trace[slot] = 0;
        load[slot] = 0;
        const k = slot * 4;
        const capacity = Math.max(-height[slot] * 2, 0);
        const deposited = Math.min(available, capacity);
        rest[k + 2] += deposited;
        if (provenance) provenance[k + 1] += deposited * fraction;
        height[slot] = surface(slot, rest, crust, tag);
        const excess = available - deposited;
        if (excess <= 0) continue;
        let next = -1;
        for (let direction = 0; direction < 6; direction++) {
          const candidate = graph.neighbours[slot * 6 + direction];
          if (
            candidate >= 0 &&
            queued[candidate] !== 2 &&
            height[candidate] < -1e-7 &&
            (next < 0 || height[candidate] < height[next])
          )
            next = candidate;
        }
        if (next < 0) {
          const result = spill.fill(slot, excess, height, (at, amount) => {
            rest[at * 4 + 2] += amount;
            if (provenance) provenance[at * 4 + 1] += amount * fraction;
            height[at] = surface(at, rest, crust, tag);
          });
          if (result.receiver >= 0 && result.excess > 0) {
            load[result.receiver] += result.excess;
            if (trace) trace[result.receiver] += result.excess * fraction;
            if (!queued[result.receiver]) {
              queued[result.receiver] = 1;
              seaQueue.push(result.receiver);
            }
          }
        } else {
          load[next] += excess;
          if (trace) trace[next] += excess * fraction;
          if (!queued[next]) {
            queued[next] = 1;
            seaQueue.push(next);
          }
        }
      }
      return { routeMilliseconds, worn, delivered };
    },
  };
}
