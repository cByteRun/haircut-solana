import { xFooter, xLength, xLimit } from '../shared/share.ts';

/** Whether a draft with its attribution and a page link stays inside one X post. */
export const fitsPost = (lines: string[]) => xLength([...lines, xFooter, 'https://pulse.example/case'].join('\n')) <= xLimit;
