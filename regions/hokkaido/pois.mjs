import { SAPPORO_POIS } from './pois/sapporo.mjs';
import { DO_O_AND_NAN_POIS } from './pois/do_o_and_nan.mjs';
import { DO_HOKU_AND_TO_POIS } from './pois/do_hoku_and_to.mjs';

export { SAPPORO_POIS, DO_O_AND_NAN_POIS, DO_HOKU_AND_TO_POIS };

export const HOKKAIDO_POIS = [
  ...SAPPORO_POIS,
  ...DO_O_AND_NAN_POIS,
  ...DO_HOKU_AND_TO_POIS,
];
