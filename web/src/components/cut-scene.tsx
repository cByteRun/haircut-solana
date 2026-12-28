import { useEffect, useRef } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { AbsoluteFill, Easing, interpolate, random, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Coin, coinParts, impactMs } from '@/components/coin';

/**
 * The sale as a Remotion composition: a coin lands and settles, waits for a guess, and is cut when the reader sells.
 * One timeline, two parts. It moves only on arrival and on the reader's press, so nothing loops.
 */

const fps = 60;
const landed = 4 * fps;
const sellAt = landed + 1;
const impact = Math.round(impactMs / 1000 * fps);
const end = sellAt + impact + 2 * fps;

const out = Easing.bezier(0.16, 1, 0.3, 1);
const into = Easing.bezier(0.7, 0, 0.84, 0);
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

type SceneProps = { ticker: string; label: string; kept: number; guess: number };

function CutScene({ ticker, label, kept, guess }: SceneProps) {
  const frame = useCurrentFrame();
  const { fps: rate } = useVideoConfig();
  const share = 1 - kept;
  const selling = frame >= sellAt;
  const t = frame - sellAt;
  const hit = t - impact;

  // Arrival: drops in, then rocks to a stop.
  const drop = spring({ frame, fps: rate, config: { damping: 13, stiffness: 120, mass: 0.8 } });
  const rock = selling ? 0 : Math.sin(frame / 15) * 9 * Math.exp(-frame / 55);
  // The press: a breath in, then the hit pushes back.
  const wind = selling ? interpolate(t, [0, impact - 6, impact], [1, 0.9, 1], { easing: Easing.inOut(Easing.quad), ...clamp }) : 1;
  const force = 0.35 + 0.65 * Math.min(1, share * 2);
  const shake = hit >= 0 ? Math.exp(-hit / 7) * 26 * force : 0;
  const apart = hit >= 0 ? spring({ frame: hit, fps: rate, config: { damping: 9, stiffness: 130, mass: 0.7 } }) * (1 + share) : 0;
  const lost = interpolate(hit, [0, 10], [0, 1], { easing: out, ...clamp });
  const spin = hit >= 0 ? Math.sin(hit / 9) * 7 * Math.exp(-hit / 22) * force : 0;

  // The blade runs along the real cut.
  const { d, h } = coinParts(share);
  const blade = interpolate(t, [impact - 9, impact + 3], [0, 1], { easing: into, ...clamp });
  const bladeOut = interpolate(hit, [0, 16], [1, 0], { easing: out, ...clamp });
  const reach = h + 60;

  const shards = hit >= 0 && share > 0.005 ? Array.from({ length: Math.round(10 + 26 * Math.min(1, share * 1.4)) }, (_, index) => {
    const pick = (name: string) => random(`${ticker}${name}${index}`);
    const angle = -Math.PI / 4 + (pick('a') - 0.5) * 2.6;
    const speed = (3 + pick('v') * 6) * force;
    const along = (pick('p') * 2 - 1) * h;
    // From a point of the cut, in page axes.
    const x0 = (d + along) * Math.SQRT1_2;
    const y0 = (-d + along) * Math.SQRT1_2;
    return {
      key: index, size: 3 + pick('s') * 7, turn: hit * (pick('r') - 0.5) * 22,
      x: x0 + Math.cos(angle) * speed * hit, y: y0 + Math.sin(angle) * speed * hit + 0.13 * hit * hit,
      opacity: interpolate(hit, [16, 46], [1, 0], { easing: into, ...clamp }),
    };
  }) : [];

  return (
    <AbsoluteFill style={{ transform: `translate(${Math.sin(hit * 2.1) * shake}px, ${Math.cos(hit * 2.7) * shake}px)` }}>
      <AbsoluteFill style={{ opacity: interpolate(frame, [0, 10], [0, 1], { easing: out, ...clamp }), transform: `translateY(${interpolate(drop, [0, 1], [-420, 0])}px) rotate(${rock + interpolate(drop, [0, 1], [-35, 0])}deg) scale(${interpolate(drop, [0, 1], [0.8, 1]) * wind})` }}>
        <Coin kept={hit >= 0 ? kept : 1} apart={apart} lost={lost} spin={spin} label={label} sublabel={ticker} mark={guess < 1 ? guess : null} className="size-full" />
      </AbsoluteFill>
      <svg viewBox="-128 -128 256 256" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        {selling && blade > 0 && bladeOut > 0 && <line transform="rotate(-45)" x1={d} x2={d} y1={-reach + 2 * reach * Math.max(0, blade - 0.55)} y2={-reach + 2 * reach * blade} style={{ stroke: 'var(--foreground)' }} strokeWidth={5 * bladeOut} strokeLinecap="round" opacity={bladeOut} />}
        {shards.map(({ key, size, turn, x, y, opacity }) => <rect key={key} x={-size / 2} y={-size / 2} width={size} height={size * 0.6} rx={1} transform={`translate(${x} ${y}) rotate(${turn})`} style={{ fill: 'var(--cut)' }} opacity={opacity} />)}
      </svg>
    </AbsoluteFill>
  );
}

export default function CutPlayer({ sold, round, ...scene }: SceneProps & { sold: boolean; round: number }) {
  const player = useRef<PlayerRef>(null);
  useEffect(() => {
    const current = player.current;
    if (!current) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const last = sold ? end - 1 : landed;
    if (still) { current.pause(); current.seekTo(last); return; }
    current.seekTo(sold ? sellAt : 0);
    current.play();
    const stop = ({ detail }: { detail: { frame: number } }) => { if (detail.frame >= last) current.pause(); };
    current.addEventListener('frameupdate', stop);
    return () => current.removeEventListener('frameupdate', stop);
  }, [sold, round]);
  // The scene is silent. Without `initiallyMuted` the Player waits for an audio context the browser blocks.
  return (
    <Player ref={player} component={CutScene} inputProps={scene} durationInFrames={end} fps={fps} compositionWidth={1000} compositionHeight={1000}
      initiallyMuted numberOfSharedAudioTags={0} moveToBeginningWhenEnded={false} overflowVisible style={{ width: '100%', height: '100%' }} />
  );
}
