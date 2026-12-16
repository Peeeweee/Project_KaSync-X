import { useEffect, useMemo, useRef } from 'react';
import { useHandStore } from '../store/handState';
import { useMusicStore } from '../store/musicState';
import { CHORD_QUALITIES } from '../music/chords';
import { getWedgePath } from './RootWheel';
import { isVolumeHand } from '../store/volumeGesture';
import { getScreenHands } from '../tracking/handUtils';

export function QualityWheel() {
  const mode = useMusicStore((state) => state.mode);
  const showExtendedQualities = useMusicStore(state => state.showExtendedQualities);
  const hoveredQuality = useMusicStore((state) => state.hoveredQuality);

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const layoutCache = useRef({ width: 0, height: 0, left: 0, top: 0 });

  const SIZE = 550;
  const CENTER = SIZE / 2;
  const INNER_RADIUS = 75;
  const BASIC_RADIUS = 195;
  const EXTENDED_RADIUS = 250;

  const basicWedge = useMemo(() => getWedgePath(INNER_RADIUS, BASIC_RADIUS, 360 / CHORD_QUALITIES.basic.length), []);
  const extendedWedge = useMemo(() => getWedgePath(BASIC_RADIUS + 5, EXTENDED_RADIUS, 360 / CHORD_QUALITIES.extended.length), []);

  useEffect(() => {
    const updateLayout = () => {
      if (svgRef.current) {
        const rect = svgRef.current.getBoundingClientRect();
        layoutCache.current = { width: rect.width, height: rect.height, left: rect.left, top: rect.top };
      }
    };
    updateLayout();
    window.addEventListener('resize', updateLayout);
    if (typeof ResizeObserver === 'undefined' || !svgRef.current) {
      return () => window.removeEventListener('resize', updateLayout);
    }
    const observer = new ResizeObserver(updateLayout);
    observer.observe(svgRef.current);
    return () => {
      window.removeEventListener('resize', updateLayout);
      observer.disconnect();
    };
  }, [mode]);

  useEffect(() => {
    const unsub = useHandStore.subscribe((state) => {
      if (useMusicStore.getState().mode !== 'Chord') return;
      
      const hands = state.smoothedHands;
      const { rightHand } = getScreenHands(hands);
      const hand = rightHand ?? hands[0];
      if (hand && isVolumeHand(hand)) return;

      if (!state.isTracking || !hand) {
        if (containerRef.current) containerRef.current.style.transform = 'translate(-50%, -50%)';
        const music = useMusicStore.getState();
        if (hands.length === 0 && music.hoveredQuality) music.setMusicState({ hoveredQuality: null });
        return;
      }

      const { indexTipPosition } = hand;
      
      let wheelCenterX = 0.75;
      let wheelCenterY = 0.5;

      if (svgRef.current) {
        const rect = layoutCache.current;
        if (rect.width > 0 && rect.height > 0) {
          wheelCenterX = (rect.left + rect.width / 2) / (window.innerWidth || 1024);
          wheelCenterY = (rect.top + rect.height / 2) / (window.innerHeight || 768);
        }
      }

      const viewportWidth = window.innerWidth || 1024;
      const viewportHeight = window.innerHeight || 768;
      const dx = (indexTipPosition.x - wheelCenterX) * viewportWidth;
      const rawDy = (indexTipPosition.y - wheelCenterY) * viewportHeight;
      const dist = Math.hypot(dx, rawDy);
      const measuredWidth = layoutCache.current.width;
      const renderedSize = measuredWidth > 0 ? measuredWidth : SIZE;
      const scale = renderedSize / SIZE;
      const INNER_DEAD = INNER_RADIUS * scale;
      const maxOuterRadius = showExtendedQualities ? EXTENDED_RADIUS : BASIC_RADIUS;
      const OUTER_DEAD = (maxOuterRadius + 65) * scale;
      const isInActiveZone = dist >= INNER_DEAD && dist <= OUTER_DEAD;

      if (isInActiveZone) {
        if (containerRef.current) {
          const parallaxX = Math.max(-10, Math.min(10, dx * 0.04));
          const parallaxY = Math.max(-10, Math.min(10, rawDy * 0.04));
          containerRef.current.style.transform = `translate(calc(-50% + ${parallaxX}px), calc(-50% + ${parallaxY}px))`;
        }

        // Calculate angle where UP (12 o'clock) = 0, RIGHT (3 o'clock) = PI/2
        // Screen Y increases downward, so -rawDy points UP
        let angle = Math.atan2(dx, -rawDy);
        if (angle < 0) angle += 2 * Math.PI;

        const isExtended = dist > (BASIC_RADIUS + 3) * scale && showExtendedQualities;

        const music = useMusicStore.getState();
        let nextQuality = music.hoveredQuality;

        if (isExtended) {
          const segAngle = (2 * Math.PI) / CHORD_QUALITIES.extended.length;
          const index = Math.floor((angle + segAngle / 2) / segAngle) % CHORD_QUALITIES.extended.length;
          nextQuality = CHORD_QUALITIES.extended[index];
        } else {
          const segAngle = (2 * Math.PI) / CHORD_QUALITIES.basic.length;
          const index = Math.floor((angle + segAngle / 2) / segAngle) % CHORD_QUALITIES.basic.length;
          nextQuality = CHORD_QUALITIES.basic[index];
        }

        if (nextQuality !== music.hoveredQuality) {
          music.setMusicState({ hoveredQuality: nextQuality });
        }
      } else {
        if (containerRef.current) containerRef.current.style.transform = 'translate(-50%, -50%)';
        // const music = useMusicStore.getState();
        // if (music.hoveredQuality) music.setMusicState({ hoveredQuality: null });
      }
    });

    return unsub;
  }, [showExtendedQualities]);

  if (mode !== 'Chord') return null;

  const basicIndex = CHORD_QUALITIES.basic.indexOf(hoveredQuality!);
  const extendedIndex = CHORD_QUALITIES.extended.indexOf(hoveredQuality!);

  return (
    <div 
      ref={containerRef}
      className="kasync-quality-wheel kasync-performance-wheel kasync-performance-wheel--right absolute z-30 pointer-events-none drop-shadow-2xl"
      style={{ transform: 'translate(-50%, -50%)' }}
    >
      <svg ref={svgRef} width="100%" height="100%" viewBox={`0 0 ${SIZE} ${SIZE}`} className="kasync-wheel-svg">
        {/* Holographic Concentric Jarvis Rings */}
        <g style={{ transformOrigin: 'center' }} className="kasync-jarvis-orbit opacity-40">
          <circle cx={CENTER} cy={CENTER} r={EXTENDED_RADIUS + 15} fill="none" stroke="var(--color-secondary)" strokeWidth="1.2" strokeDasharray="24 10 4 10" />
        </g>
        <g style={{ transformOrigin: 'center' }} className="kasync-jarvis-orbit--reverse opacity-30">
          <circle cx={CENTER} cy={CENTER} r={EXTENDED_RADIUS + 23} fill="none" stroke="var(--color-primary-glow)" strokeWidth="0.75" strokeDasharray="6 14" />
        </g>
        <circle cx={CENTER} cy={CENTER} r={EXTENDED_RADIUS} fill="rgba(3,3,5,0.6)" stroke="var(--color-metal)" strokeWidth="1" />
        <g transform={`translate(${CENTER}, ${CENTER})`}>
          {CHORD_QUALITIES.basic.map((quality, index) => {
            const isActive = index === basicIndex;
            const fill = isActive ? 'var(--color-secondary)' : 'var(--color-metal)';
            const stroke = isActive ? 'var(--color-secondary)' : 'var(--color-metal-light)';
            const angleDeg = (360 / CHORD_QUALITIES.basic.length) * index;
            const angleRad = ((angleDeg - 90) * Math.PI) / 180;
            
            const basicMidR = (INNER_RADIUS + BASIC_RADIUS) / 2;
            const tx = basicMidR * Math.cos(angleRad);
            const ty = basicMidR * Math.sin(angleRad);

            const wedgeClass = isActive 
              ? 'opacity-100' 
              : 'animate-breathe opacity-60';

            return (
              <g key={quality}>
                <g transform={`rotate(${angleDeg - 90})`}>
                  <g className={wedgeClass} style={{ transformOrigin: '0 0' }}>
                    <path d={basicWedge} fill={fill} stroke={stroke} strokeWidth="2" />
                  </g>
                </g>
                <text
                  x={tx}
                  y={ty}
                  fill={isActive ? "white" : "var(--color-secondary)"}
                  fontSize="13"
                  fontWeight="bold"
                  letterSpacing="1"
                  textAnchor="middle"
                  alignmentBaseline="middle"
                  opacity={isActive ? 1 : 0.6}
                  className="pointer-events-none"
                  style={{}}
                >
                  {quality || 'maj'}
                </text>
              </g>
            );
          })}

          {showExtendedQualities && CHORD_QUALITIES.extended.map((quality, index) => {
            const isActive = index === extendedIndex;
            const fill = isActive ? 'var(--color-secondary)' : 'var(--color-metal)';
            const stroke = isActive ? 'var(--color-secondary)' : 'var(--color-metal-light)';
            const angleDeg = (360 / CHORD_QUALITIES.extended.length) * index;
            const angleRad = ((angleDeg - 90) * Math.PI) / 180;
            
            const extMidR = (BASIC_RADIUS + EXTENDED_RADIUS) / 2;
            const tx = extMidR * Math.cos(angleRad);
            const ty = extMidR * Math.sin(angleRad);

            const wedgeClass = isActive 
              ? 'opacity-100' 
              : 'animate-breathe opacity-30';

            return (
              <g key={quality}>
                <g transform={`rotate(${angleDeg - 90})`}>
                  <g className={wedgeClass} style={{ transformOrigin: '0 0' }}>
                    <path d={extendedWedge} fill={fill} stroke={stroke} strokeWidth="2" />
                  </g>
                </g>
                <text
                  x={tx}
                  y={ty}
                  fill={isActive ? "white" : "var(--color-secondary)"}
                  fontSize="11"
                  fontWeight="500"
                  letterSpacing="1"
                  textAnchor="middle"
                  alignmentBaseline="middle"
                  opacity={isActive ? 1 : 0.4}
                  className="pointer-events-none"
                  style={{}}
                >
                  {quality}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
