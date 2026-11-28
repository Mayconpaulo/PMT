import React from 'react';

interface VehicleStageImageProps {
  src: string;
  alt: string;
  size?: 'hero' | 'dossier' | 'card' | 'compact' | 'login';
  interactive?: boolean;
  className?: string;
}

const STAGE_STYLES = {
  hero: {
    container: 'px-3 sm:px-5 pt-4 pb-6',
    topSpotlight:
      'inset-x-6 top-0 h-44 bg-[radial-gradient(ellipse_70%_70%_at_50%_18%,rgba(255,255,255,0.045)_0%,transparent_72%)]',
    floorGlow:
      'inset-x-3 bottom-1 h-24 sm:h-28 bg-[radial-gradient(ellipse_80%_62%_at_50%_76%,rgba(255,255,255,0.09)_0%,rgba(255,255,255,0.025)_48%,transparent_78%)]',
    ambientShadow:
      'bottom-3 sm:bottom-4 w-[82%] h-9 sm:h-11 -rotate-[3.5deg] bg-black/90 blur-xl',
    contactShadow:
      'bottom-[18px] sm:bottom-[22px] w-[68%] h-3.5 sm:h-4 -rotate-[3.5deg] bg-black blur-[5px]',
    image:
      'relative z-10 w-auto max-w-[95%] max-h-[93%] object-contain drop-shadow-[0_16px_16px_rgba(0,0,0,0.88)]',
  },
  dossier: {
    container: 'px-4 sm:px-8 pt-5 pb-8',
    topSpotlight:
      'inset-x-8 top-0 h-52 bg-[radial-gradient(ellipse_68%_72%_at_50%_18%,rgba(255,255,255,0.05)_0%,transparent_74%)]',
    floorGlow:
      'inset-x-6 bottom-2 h-28 sm:h-36 bg-[radial-gradient(ellipse_78%_60%_at_50%_75%,rgba(255,255,255,0.095)_0%,rgba(255,255,255,0.025)_50%,transparent_78%)]',
    ambientShadow:
      'bottom-4 sm:bottom-5 w-[78%] max-w-[700px] h-11 sm:h-14 -rotate-[3.5deg] bg-black/90 blur-xl',
    contactShadow:
      'bottom-[24px] sm:bottom-[30px] w-[64%] max-w-[560px] h-4 sm:h-5 -rotate-[3.5deg] bg-black blur-[6px]',
    image:
      'relative z-10 w-auto max-w-[93%] max-h-[93%] object-contain drop-shadow-[0_20px_20px_rgba(0,0,0,0.9)]',
  },
  login: {
    container: 'px-2 sm:px-4 pt-3 pb-7',
    topSpotlight:
      'inset-x-4 top-0 h-48 bg-[radial-gradient(ellipse_72%_70%_at_50%_20%,rgba(255,255,255,0.05)_0%,transparent_75%)]',
    floorGlow:
      'inset-x-2 bottom-1 h-28 sm:h-32 bg-[radial-gradient(ellipse_82%_58%_at_50%_76%,rgba(255,255,255,0.095)_0%,rgba(255,255,255,0.02)_52%,transparent_78%)]',
    ambientShadow:
      'bottom-3 sm:bottom-4 w-[84%] h-10 sm:h-12 -rotate-[3.5deg] bg-black/95 blur-xl',
    contactShadow:
      'bottom-[20px] sm:bottom-[24px] w-[68%] h-4 sm:h-5 -rotate-[3.5deg] bg-black blur-[6px]',
    image:
      'relative z-10 w-auto max-w-[96%] max-h-[94%] object-contain drop-shadow-[0_22px_22px_rgba(0,0,0,0.92)]',
  },
  card: {
    container: 'px-1.5 pt-1 pb-2.5',
    topSpotlight: '',
    floorGlow:
      'inset-x-0 bottom-0 h-10 bg-[radial-gradient(ellipse_78%_60%_at_50%_75%,rgba(255,255,255,0.08)_0%,transparent_75%)]',
    ambientShadow:
      'bottom-1 w-[82%] h-3.5 -rotate-[3.5deg] bg-black/85 blur-[6px]',
    contactShadow:
      'bottom-1.5 w-[68%] h-2 -rotate-[3.5deg] bg-black blur-[2.5px]',
    image:
      'relative z-10 w-auto max-w-[96%] max-h-[94%] object-contain drop-shadow-[0_6px_6px_rgba(0,0,0,0.82)]',
  },
  compact: {
    container: 'px-0.5 pt-0.5 pb-1.5',
    topSpotlight: '',
    floorGlow:
      'inset-x-0 bottom-0 h-5 bg-[radial-gradient(ellipse_80%_65%_at_50%_78%,rgba(255,255,255,0.065)_0%,transparent_75%)]',
    ambientShadow:
      'bottom-0.5 w-[84%] h-2 -rotate-[3.5deg] bg-black/80 blur-[3px]',
    contactShadow:
      'bottom-1 w-[70%] h-1 -rotate-[3.5deg] bg-black/95 blur-[1.5px]',
    image:
      'relative z-10 w-auto max-w-[98%] max-h-[96%] object-contain drop-shadow-[0_4px_4px_rgba(0,0,0,0.78)]',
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
      {/* Subtle overhead studio light falloff */}
      {styles.topSpotlight && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute ${styles.topSpotlight}`}
        />
      )}

      {/* Subtle studio tarmac light falloff so dark tires & shadows separate cleanly from obsidian surface */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute rounded-full ${styles.floorGlow}`}
      />

      {/* Wide soft under-chassis ambient shadow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-[100%] transition-transform duration-200 ${styles.ambientShadow} ${
          interactive ? 'group-hover:scale-x-[1.04]' : ''
        }`}
      />

      {/* Tight dark tire contact shadow grounding the vehicle */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-[100%] transition-transform duration-200 ${styles.contactShadow} ${
          interactive ? 'group-hover:scale-x-[1.03]' : ''
        }`}
      />

      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`${styles.image} transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          interactive ? 'group-hover:scale-[1.035] group-hover:-translate-y-0.5' : ''
        }`}
      />
    </div>
  );
};
