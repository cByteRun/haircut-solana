import { methodology } from '../shared/methodology.ts';
import type { ExitLevel } from '../shared/types.ts';

/** Exit Capacity level of a position given as a share of the main pool reserve. The only place the limits are applied. */
export const exitLevel = (share: number | null): ExitLevel =>
  share == null || !Number.isFinite(share) || share < 0 ? 'Unknown' : share <= methodology.exit.high ? 'High' : share <= methodology.exit.medium ? 'Medium' : 'Low';

/** The reference position (`positionProbeUsd`) against a main pool reserve: read by the controls. */
export function probeExit(reserve: number | null) {
  const share = reserve != null && Number.isFinite(reserve) && reserve > 0 ? methodology.positionProbeUsd / reserve : null;
  return { usd: methodology.positionProbeUsd, share, level: exitLevel(share) };
}
