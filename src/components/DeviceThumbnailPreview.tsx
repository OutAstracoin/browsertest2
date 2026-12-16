import React from 'react';
import type { DeviceCategory, DeviceFoldVariant } from '../shared/types';

export interface ThumbnailGeometry {
  boxWidth: number;
  boxHeight: number;
  x: number;
  y: number;
  radius: number;
  bezel: number;
}

/**
 * Pure geometry calculator that scales a device's physical viewport dimensions
 * proportionally inside a fixed square canvas while maintaining readable minimums.
 */
export function computeThumbnailBox(
  viewportWidth: number,
  viewportHeight: number,
  canvasSize: number,
  category: DeviceCategory,
): ThumbnailGeometry {
  const safeW = Math.max(240, Number.isFinite(viewportWidth) ? viewportWidth : 1280);
  const safeH = Math.max(240, Number.isFinite(viewportHeight) ? viewportHeight : 800);
  const ratio = safeW / safeH;

  const pad = category === 'desktop' ? Math.max(3, Math.round(canvasSize * 0.14)) : Math.max(2, Math.round(canvasSize * 0.08));
  const maxW = canvasSize - pad * 2;
  const maxH = category === 'desktop' ? canvasSize - pad * 2 - Math.max(3, Math.round(canvasSize * 0.12)) : canvasSize - pad * 2;

  let boxW: number;
  let boxH: number;
  if (ratio >= maxW / maxH) {
    boxW = maxW;
    boxH = maxW / ratio;
  } else {
    boxH = maxH;
    boxW = maxH * ratio;
  }

  const minSide = Math.max(8, Math.round(canvasSize * 0.24));
  boxW = Math.max(minSide, Math.min(maxW, Math.round(boxW)));
  boxH = Math.max(minSide, Math.min(maxH, Math.round(boxH)));

  const x = Math.round((canvasSize - boxW) / 2);
  const y = category === 'desktop' ? Math.round((canvasSize - boxH - Math.max(4, canvasSize * 0.12)) / 2) : Math.round((canvasSize - boxH) / 2);

  const radius =
    category === 'mobile'
      ? Math.max(2.5, Math.min(6, Math.round(canvasSize * 0.09)))
      : category === 'tablet' || category === 'foldable'
        ? Math.max(2, Math.min(5, Math.round(canvasSize * 0.07)))
        : 2;

  const bezel = canvasSize <= 24 ? 1.5 : canvasSize <= 44 ? 2 : 3;

  return { boxWidth: boxW, boxHeight: boxH, x, y, radius, bezel };
}

interface DeviceThumbnailPreviewProps {
  width: number;
  height: number;
  category: DeviceCategory;
  foldVariant?: DeviceFoldVariant;
  isCustom?: boolean;
  active?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<DeviceThumbnailPreviewProps['size']>, number> = {
  xs: 20,
  sm: 38,
  md: 52,
  lg: 84,
};

export const DeviceThumbnailPreview: React.FC<DeviceThumbnailPreviewProps> = ({
  width,
  height,
  category,
  foldVariant,
  isCustom = false,
  active = false,
  size = 'sm',
  className = '',
}) => {
  const dim = SIZE_MAP[size];
  const geom = computeThumbnailBox(width, height, dim, category);
  const innerX = geom.x + geom.bezel;
  const innerY = geom.y + geom.bezel;
  const innerW = Math.max(4, geom.boxWidth - geom.bezel * 2);
  const innerH = Math.max(4, geom.boxHeight - geom.bezel * 2);
  const compact = dim <= 24;

  const effectiveFold: DeviceFoldVariant | undefined =
    category === 'foldable'
      ? foldVariant || (width >= 600 ? 'book' : 'clamshell')
      : undefined;

  const isLandscape = width > height;
  const frameStroke = active ? 'var(--accent)' : 'var(--ink-muted)';
  const frameFill = active ? 'var(--surface)' : 'var(--surface-elevated)';
  const screenFill = active ? 'var(--accent-dim)' : 'var(--surface-deep)';
  const accentStroke = active ? 'var(--accent)' : 'var(--border-strong)';

  return (
    <svg
      width={dim}
      height={dim}
      viewBox={`0 0 ${dim} ${dim}`}
      aria-hidden="true"
      className={`shrink-0 select-none ${className}`}
    >
      {/* Subtle blueprint frame backing on larger previews */}
      {!compact && (
        <rect
          x={0.5}
          y={0.5}
          width={dim - 1}
          height={dim - 1}
          rx={2}
          fill="var(--surface-deep)"
          stroke={active ? 'var(--accent)' : 'var(--border)'}
          strokeWidth={1}
        />
      )}

      {/* Outer device chassis */}
      <rect
        x={geom.x}
        y={geom.y}
        width={geom.boxWidth}
        height={geom.boxHeight}
        rx={geom.radius}
        fill={frameFill}
        stroke={frameStroke}
        strokeWidth={compact ? 1.2 : 1.5}
      />

      {/* Inner display screen */}
      <rect
        x={innerX}
        y={innerY}
        width={innerW}
        height={innerH}
        rx={Math.max(1, geom.radius - 1.5)}
        fill={screenFill}
      />

      {/* Category-specific hardware & screen layout cues */}
      {category === 'mobile' && !compact && (
        <>
          {/* Dynamic island / speaker bar */}
          <rect
            x={geom.x + geom.boxWidth / 2 - Math.max(3, innerW * 0.22)}
            y={innerY + 1.5}
            width={Math.max(6, innerW * 0.44)}
            height={1.8}
            rx={0.9}
            fill={frameStroke}
          />
          {/* Minimal screen wireframe bars */}
          <rect
            x={innerX + 2}
            y={innerY + 5.5}
            width={Math.max(3, innerW - 4)}
            height={Math.max(2, innerH * 0.22)}
            rx={0.8}
            fill={accentStroke}
            opacity={0.55}
          />
          <rect
            x={innerX + 2}
            y={innerY + 5.5 + Math.max(2, innerH * 0.22) + 2}
            width={Math.max(3, (innerW - 4) * 0.72)}
            height={2}
            rx={0.5}
            fill={frameStroke}
            opacity={0.45}
          />
          {/* Home indicator */}
          <line
            x1={geom.x + geom.boxWidth / 2 - Math.max(2.5, innerW * 0.2)}
            y1={innerY + innerH - 2}
            x2={geom.x + geom.boxWidth / 2 + Math.max(2.5, innerW * 0.2)}
            y2={innerY + innerH - 2}
            stroke={frameStroke}
            strokeWidth={1.1}
            strokeLinecap="round"
            opacity={0.7}
          />
        </>
      )}

      {category === 'tablet' && !compact && (
        <>
          {/* Front camera lens */}
          <circle cx={geom.x + geom.boxWidth / 2} cy={geom.y + geom.bezel / 2 + 0.5} r={0.9} fill={frameStroke} />
          {/* Two-column tablet layout preview */}
          <rect
            x={innerX + 2}
            y={innerY + 2.5}
            width={Math.max(3, (innerW - 5) * 0.32)}
            height={Math.max(4, innerH - 6)}
            rx={0.8}
            fill={accentStroke}
            opacity={0.45}
          />
          <rect
            x={innerX + 3 + Math.max(3, (innerW - 5) * 0.32)}
            y={innerY + 2.5}
            width={Math.max(3, (innerW - 5) * 0.68)}
            height={Math.max(3, innerH * 0.34)}
            rx={0.8}
            fill={accentStroke}
            opacity={0.65}
          />
          <rect
            x={innerX + 3 + Math.max(3, (innerW - 5) * 0.32)}
            y={innerY + 4.5 + Math.max(3, innerH * 0.34)}
            width={Math.max(3, (innerW - 5) * 0.52)}
            height={2}
            rx={0.5}
            fill={frameStroke}
            opacity={0.45}
          />
        </>
      )}

      {category === 'foldable' && effectiveFold === 'clamshell' && (
        <>
          {/* Horizontal clamshell fold hinge line */}
          <line
            x1={geom.x + 1}
            y1={geom.y + geom.boxHeight / 2}
            x2={geom.x + geom.boxWidth - 1}
            y2={geom.y + geom.boxHeight / 2}
            stroke="var(--accent)"
            strokeWidth={compact ? 1 : 1.4}
            strokeDasharray={compact ? undefined : '2 1.5'}
          />
          {!compact && (
            <>
              <rect
                x={innerX + 2}
                y={innerY + 2.5}
                width={Math.max(3, innerW - 4)}
                height={Math.max(2, innerH * 0.3)}
                rx={0.8}
                fill={accentStroke}
                opacity={0.5}
              />
              <rect
                x={innerX + 2}
                y={geom.y + geom.boxHeight / 2 + 2.5}
                width={Math.max(3, innerW - 4)}
                height={Math.max(2, innerH * 0.28)}
                rx={0.8}
                fill={accentStroke}
                opacity={0.35}
              />
            </>
          )}
        </>
      )}

      {category === 'foldable' && effectiveFold === 'dual-screen' && (
        <>
          {/* Physical dual-screen hinge seam */}
          <rect
            x={geom.x + geom.boxWidth / 2 - (compact ? 0.8 : 1.4)}
            y={geom.y}
            width={compact ? 1.6 : 2.8}
            height={geom.boxHeight}
            fill={frameStroke}
          />
          <line
            x1={geom.x + geom.boxWidth / 2}
            y1={geom.y + 1}
            x2={geom.x + geom.boxWidth / 2}
            y2={geom.y + geom.boxHeight - 1}
            stroke="var(--accent)"
            strokeWidth={0.9}
          />
          {!compact && (
            <>
              <rect
                x={innerX + 1.5}
                y={innerY + 2.5}
                width={Math.max(2, innerW / 2 - 4)}
                height={Math.max(3, innerH - 5)}
                rx={0.6}
                fill={accentStroke}
                opacity={0.5}
              />
              <rect
                x={geom.x + geom.boxWidth / 2 + 2.2}
                y={innerY + 2.5}
                width={Math.max(2, innerW / 2 - 4)}
                height={Math.max(3, innerH - 5)}
                rx={0.6}
                fill={accentStroke}
                opacity={0.5}
              />
            </>
          )}
        </>
      )}

      {category === 'foldable' && effectiveFold === 'cover' && (
        <>
          {/* Spine hinge rail on left edge of tall folded cover display */}
          <rect
            x={geom.x - 1}
            y={geom.y + 2}
            width={2.2}
            height={Math.max(4, geom.boxHeight - 4)}
            rx={1}
            fill="var(--accent)"
          />
          {!compact && (
            <rect
              x={innerX + 1.8}
              y={innerY + 3}
              width={Math.max(2, innerW - 3.6)}
              height={Math.max(3, innerH * 0.28)}
              rx={0.6}
              fill={accentStroke}
              opacity={0.55}
            />
          )}
        </>
      )}

      {category === 'foldable' && effectiveFold === 'book' && (
        <>
          {/* Book-style vertical center crease */}
          <line
            x1={geom.x + geom.boxWidth / 2}
            y1={geom.y + 1}
            x2={geom.x + geom.boxWidth / 2}
            y2={geom.y + geom.boxHeight - 1}
            stroke="var(--accent)"
            strokeWidth={compact ? 1 : 1.3}
            strokeDasharray={compact ? undefined : '2.2 1.5'}
          />
          {!compact && (
            <>
              <rect
                x={innerX + 2}
                y={innerY + 2.5}
                width={Math.max(2, innerW / 2 - 3.5)}
                height={Math.max(3, innerH * 0.42)}
                rx={0.7}
                fill={accentStroke}
                opacity={0.55}
              />
              <rect
                x={geom.x + geom.boxWidth / 2 + 1.8}
                y={innerY + 2.5}
                width={Math.max(2, innerW / 2 - 3.8)}
                height={Math.max(3, innerH * 0.42)}
                rx={0.7}
                fill={accentStroke}
                opacity={0.4}
              />
            </>
          )}
        </>
      )}

      {category === 'desktop' && (
        <>
          {/* Monitor stand neck + foot */}
          <rect
            x={geom.x + geom.boxWidth / 2 - Math.max(1.5, dim * 0.05)}
            y={geom.y + geom.boxHeight}
            width={Math.max(3, dim * 0.1)}
            height={Math.max(2.5, dim * 0.08)}
            fill={frameStroke}
          />
          <rect
            x={geom.x + geom.boxWidth / 2 - Math.max(4, geom.boxWidth * 0.24)}
            y={geom.y + geom.boxHeight + Math.max(2.5, dim * 0.08)}
            width={Math.max(8, geom.boxWidth * 0.48)}
            height={compact ? 1.2 : 1.8}
            rx={0.6}
            fill={frameStroke}
          />
          {!compact && (
            <>
              <rect
                x={innerX + 2}
                y={innerY + 2}
                width={Math.max(4, innerW - 4)}
                height={2.5}
                rx={0.5}
                fill={accentStroke}
                opacity={0.6}
              />
              <rect
                x={innerX + 2}
                y={innerY + 6}
                width={Math.max(3, (innerW - 6) * 0.28)}
                height={Math.max(3, innerH - 8)}
                rx={0.5}
                fill={accentStroke}
                opacity={0.4}
              />
              <rect
                x={innerX + 4 + Math.max(3, (innerW - 6) * 0.28)}
                y={innerY + 6}
                width={Math.max(3, (innerW - 6) * 0.72)}
                height={Math.max(3, innerH - 8)}
                rx={0.5}
                fill={accentStroke}
                opacity={0.55}
              />
            </>
          )}
        </>
      )}

      {category === 'bot' && !compact && (
        <text
          x={dim / 2}
          y={dim / 2 + 3}
          textAnchor="middle"
          fontSize={Math.max(7, Math.round(dim * 0.22))}
          fontFamily="monospace"
          fontWeight="bold"
          fill={active ? 'var(--accent)' : 'var(--ink-muted)'}
        >
          &lt;/&gt;
        </text>
      )}

      {/* Landscape orientation indicator on lg preview */}
      {size === 'lg' && isLandscape && category !== 'desktop' && (
        <text
          x={dim - 4}
          y={dim - 4}
          textAnchor="end"
          fontSize={7}
          fontFamily="monospace"
          fill="var(--ink-faint)"
        >
          LANDSCAPE
        </text>
      )}

      {/* Subtle corner marker for user-defined custom presets */}
      {isCustom && !compact && (
        <polygon points={`${dim - 8},1 ${dim - 1},1 ${dim - 1},8`} fill="var(--accent)" />
      )}
    </svg>
  );
};
