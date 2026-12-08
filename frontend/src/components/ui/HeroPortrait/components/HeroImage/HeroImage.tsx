import { useState } from 'react';
import {
  getHeroIconPath,
  getHeroPortraitPath,
  getLegacyHeroIconPath,
  FALLBACK_HERO_ICON,
} from '@/utils/heroHelpers';
import './HeroImage.css';

export type HeroImageSize = 'small' | 'medium' | 'large';

export interface HeroImageProps {
  dotaUnitName: string;
  alt?: string;
  size?: HeroImageSize;
  className?: string;
  tierGlowClass?: string;
  tierGlowConfig?: {
    enableBorder: boolean;
    enableDropShadow: boolean;
    borderOpacity: number;
    dropShadowOpacity: number;
  };
  tierColors?: {
    primary: string;
    secondary: string;
  };
  onError?: () => void;
  unitId?: number; // Add unitId prop for contraption detection
  heroesData?: any; // Add heroesData prop for contraption detection
}

export const HeroImage = ({ 
  dotaUnitName, 
  alt = 'Hero', 
  size = 'medium',
  className = '',
  tierGlowClass = '',
  tierGlowConfig,
  tierColors,
  onError,
  unitId,
  heroesData
}: HeroImageProps) => {
  // 0 = preferred image, 1 = legacy small icon, 2 = generic fallback
  const [errorStage, setErrorStage] = useState(0);
  
  const preferredPath = unitId && heroesData
    ? getHeroIconPath(unitId, heroesData)
    : getHeroPortraitPath(dotaUnitName);
  const imagePath = errorStage === 0
    ? preferredPath
    : errorStage === 1 && dotaUnitName
      ? getLegacyHeroIconPath(dotaUnitName)
      : FALLBACK_HERO_ICON;

  const handleError = () => {
    if (errorStage < 2) {
      setErrorStage(errorStage + 1);
      if (errorStage === 1) onError?.();
    }
  };

  // Build dynamic CSS classes based on tier glow config
  const getTierGlowClasses = () => {
    if (!tierGlowClass || !tierGlowConfig) return tierGlowClass;
    
    const classes = [tierGlowClass];
    
    if (!tierGlowConfig.enableBorder) {
      classes.push('hero-image--no-border');
    }
    
    if (!tierGlowConfig.enableDropShadow) {
      classes.push('hero-image--no-dropshadow');
    }
    
    return classes.join(' ');
  };

  // Build dynamic styles for opacity
  const getTierGlowStyles = () => {
    if (!tierColors) return {};
    
    // If tierColors is provided but no tierGlowConfig, use default config (for synergy selection)
    // This allows synergy colors to show even when tier glow is disabled in settings
    const defaultConfig = {
      enableBorder: true,
      enableDropShadow: true,
      borderOpacity: 1,
      dropShadowOpacity: 1
    };
    const config = tierGlowConfig || defaultConfig;
    
    // Apply styles if tierGlowClass is set (normal tier glow with config) 
    // OR if tierColors is provided without tierGlowClass (synergy selection override)
    if (!tierGlowClass && tierGlowConfig) return {}; // Only skip if config exists but no class
    
    const styles: React.CSSProperties & { [key: string]: any } = {};
    
    if (config.enableBorder) {
      // Convert hex to rgba with opacity
      const borderColor = hexToRgba(tierColors.secondary, config.borderOpacity);
      styles.border = `1px solid ${borderColor}`;
    }
    
    if (config.enableDropShadow) {
      // Convert hex to rgba with opacity for both shadows
      const primaryShadow = hexToRgba(tierColors.primary, config.dropShadowOpacity);
      const secondaryShadow = hexToRgba(tierColors.secondary, config.dropShadowOpacity);
      styles.filter = `drop-shadow(0 0 3px ${primaryShadow}) drop-shadow(0 0 6px ${secondaryShadow})`;
    }
    
    return styles;
  };

  // Helper function to convert hex to rgba
  const hexToRgba = (hex: string, opacity: number): string => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
  };

  return (
    <img
      src={imagePath}
      alt={alt}
      className={`hero-image hero-image--${size} ${className} ${getTierGlowClasses()}`}
      style={getTierGlowStyles()}
      onError={handleError}
    />
  );
};

