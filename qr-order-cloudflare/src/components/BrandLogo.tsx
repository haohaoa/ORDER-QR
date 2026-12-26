import React, { useId } from 'react';

interface BrandLogoProps {
  className?: string;
}

/**
 * Logo tối giản OrderQR: 4 góc quét QR ôm nắp lồng bàn gọi món.
 * Dùng useId() để mỗi instance có gradient ID riêng (tránh lỗi tàng hình khi có 2 logo trên DOM).
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ className = 'h-9 w-9' }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const bgId = `oqr_bg_${uid}`;
  const goldId = `oqr_gold_${uid}`;

  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="OrderQR Logo"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
        <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fcd34d" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill={`url(#${bgId})`} />
      <g fill="none" stroke={`url(#${goldId})`} strokeWidth="34" strokeLinecap="round" strokeLinejoin="round">
        <path d="M104 176 V128 Q104 104 128 104 H176" />
        <path d="M336 104 H384 Q408 104 408 128 V176" />
        <path d="M104 336 V384 Q104 408 128 408 H176" />
        <path d="M336 408 H384 Q408 408 408 384 V336" />
      </g>
      <circle cx="256" cy="186" r="18" fill="#ffffff" />
      <path d="M156 296 A100 100 0 0 1 356 296 Z" fill="#ffffff" />
      <rect x="136" y="314" width="240" height="28" rx="14" fill={`url(#${goldId})`} />
    </svg>
  );
};
