import React from 'react';

interface VehicleStageImageProps {
  src: string;
  alt: string;
  size?: 'hero' | 'dossier' | 'card' | 'compact';
  interactive?: boolean;
  className?: string;
}

const STAGE_STYLES = {
  hero: {
    container: 'px-3 sm:px-5 pt-4 pb-6',
    floorGlow:
      'inset-x-4 bottom-2 h-24 sm:h-28 bg-[radial-gradient(ellipse_78%_60%_at_50%_72%,rgba(255,255,255,0.085)_0%,rgba(255,255,255,0.02)_52%,transparent_78%)]',
    ambientShadow:
      'bottom-3 sm:bottom-4 w-[80%] h-8 sm:h-10 -rotate-[3.5deg] bg-black/80 blur-xl',
    contactShadow:
      'bottom-[18px] sm:bottom-[22px] w-[66%] h-3.5 sm:h-4 -rotate-[3.5deg] bg-black/95 blur-[5px]',
    image:
      'relative z-10 w-auto max-w-[94%] max-h-[92%] object-contain drop-shadow-[0_14px_14px_rgba(0,0,0,0.78)]',
  },
  dossier: {
    container: 'px-4 sm:px-8 pt-5 pb-8',
    floorGlow:
      'inset-x-6 bottom-2 h-28 sm:h-36 bg-[radial-gradient(ellipse_76%_60%_at_50%_72%,rgba(255,255,255,0.09)_0%,rgba(255,255,255,0.02)_52%,transparent_78%)]',
    ambientShadow:
      'bottom-4 sm:bottom-5 w-[76%] max-w-[660px] h-10 sm:h-12 -rotate-[3.5deg] bg-black/85 blur-xl',
    contactShadow:
      'bottom-[24px] sm:bottom-[30px] w-[62%] max-w-[540px] h-4 sm:h-5 -rotate-[3.5deg] bg-black/95 blur-[6px]',
    image:
      'relative z-10 w-auto max-w-[92%] max-h-[92%] object-contain drop-shadow-[0_18px_18px_rgba(0,0,0,0.82)]',
  },
  card: {
    container: 'px-1.5 pt-1 pb-2.5',
    floorGlow:
      'inset-x-0 bottom-0 h-10 bg-[radial-gradient(ellipse_78%_60%_at_50%_75%,rgba(255,255,255,0.07)_0%,transparent_75%)]',
    ambientShadow:
      'bottom-1 w-[82%] h-3.5 -rotate-[3.5deg] bg-black/80 blur-[6px]',
    contactShadow:
      'bottom-1.5 w-[68%] h-2 -rotate-[3.5deg] bg-black/95 blur-[2.5px]',
    image:
      'relative z-10 w-auto max-w-[96%] max-h-[94%] object-contain drop-shadow-[0_6px_6px_rgba(0,0,0,0.75)]',
  },
  compact: {
    container: 'px-0.5 pt-0.5 pb-1.5',
    floorGlow:
      'inset-x-0 bottom-0 h-5 bg-[radial-gradient(ellipse_80%_65%_at_50%_78%,rgba(255,255,255,0.06)_0%,transparent_75%)]',
    ambientShadow:
      'bottom-0.5 w-[84%] h-2 -rotate-[3.5deg] bg-black/75 blur-[3px]',
    contactShadow:
      'bottom-1 w-[70%] h-1 -rotate-[3.5deg] bg-black/90 blur-[1.5px]',
    image:
      'relative z-10 w-auto max-w-[98%] max-h-[96%] object-contain drop-shadow-[0_4px_4px_rgba(0,0,0,0.72)]',
  },
} as const;

export const VehicleStageImage: React.FC<VehicleStageImageProps> = ({
  src,
  alt,
  size = 'hero',
  interactive = false,
  className = '',
}) => {
  const styles = STAGE_STYLES[size];

  return (
    <div
      className={`relative w-full h-full flex items-end justify-center select-none overflow-hidden ${styles.container} ${className}`}
    >
      {/* Subtle studio tarmac light falloff so dark tires & shadows separate cleanly from card surface */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute rounded-full ${styles.floorGlow}`}
      />

      {/* Wide soft under-chassis ambient shadow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-[100%] transition-all duration-300 ${styles.ambientShadow} ${
          interactive ? 'group-hover:scale-x-[1.04] group-hover:opacity-90' : ''
        }`}
      />

      {/* Tight dark tire contact shadow grounding the vehicle */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-[100%] transition-all duration-300 ${styles.contactShadow} ${
          interactive ? 'group-hover:scale-x-[1.03] group-hover:opacity-85' : ''
        }`}
      />

      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`${styles.image} transition-transform duration-300 ${
          interactive ? 'group-hover:scale-[1.04] group-hover:-translate-y-0.5' : ''
        }`}
      />
    </div>
  );
};
