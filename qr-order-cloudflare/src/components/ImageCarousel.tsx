import React, { useRef, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { normalizeDriveImageUrl } from '../utils/format';

interface ImageCarouselProps {
  images: string[];
  alt: string;
  heightClass?: string;
  /** Chiều rộng ảnh Drive tối ưu (480px cho thẻ nhỏ, 900px cho modal xem lớn) */
  targetWidth?: number;
  onClick?: () => void;
}

// Nhớ các URL ảnh đã tải xong trong phiên để chuyển loại món hiện NGAY trên frame đầu tiên (không nháy shimmer)
const LOADED_IMG_URLS = new Set<string>();

const SmoothImage: React.FC<{ src: string; alt: string; eager: boolean }> = ({ src, alt, eager }) => {
  const imgRef = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(() => LOADED_IMG_URLS.has(src));
  const [failed, setFailed] = useState(false);

  const markLoaded = () => {
    LOADED_IMG_URLS.add(src);
    if (!loaded) setLoaded(true);
  };

  // Nếu ảnh đã có trong cache trình duyệt -> hiện ngay, không nháy shimmer
  const handleRef = (el: HTMLImageElement | null) => {
    (imgRef as React.MutableRefObject<HTMLImageElement | null>).current = el;
    if (el && el.complete && el.naturalWidth > 0 && !loaded) {
      markLoaded();
    }
  };

  if (failed) {
    return (
      <div className="flex h-full w-full shrink-0 snap-center items-center justify-center bg-slate-100 text-slate-300">
        <UtensilsCrossed className="h-7 w-7" />
      </div>
    );
  }

  return (
    <div className="relative h-full w-full shrink-0 snap-center overflow-hidden bg-slate-100">
      {!loaded && <div className="shimmer-box absolute inset-0" />}
      <img
        ref={handleRef}
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={eager ? 'high' : 'low'}
        onLoad={markLoaded}
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover ${
          LOADED_IMG_URLS.has(src) ? 'opacity-100' : `transition-opacity duration-200 ease-out ${loaded ? 'opacity-100' : 'opacity-0'}`
        }`}
      />
    </div>
  );
};

/**
 * Carousel ảnh hỗ trợ vuốt ngang mượt trên điện thoại (scroll-snap)
 * kèm shimmer nền + fade-in mượt + chấm tròn báo số lượng ảnh.
 */
export const ImageCarousel: React.FC<ImageCarouselProps> = ({
  images,
  alt,
  heightClass = 'h-32 sm:h-44',
  targetWidth = 480,
  onClick,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  const normalized = images.map((u) => normalizeDriveImageUrl(u, targetWidth)).filter(Boolean);

  if (normalized.length === 0) {
    return (
      <div
        onClick={onClick}
        className={`flex w-full items-center justify-center bg-slate-100 text-slate-300 ${heightClass}`}
      >
        <UtensilsCrossed className="h-8 w-8" />
      </div>
    );
  }

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== activeIdx) setActiveIdx(Math.max(0, Math.min(normalized.length - 1, idx)));
  };

  const scrollTo = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
    setActiveIdx(idx);
  };

  return (
    <div className={`relative w-full overflow-hidden bg-slate-100 ${heightClass}`}>
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        onClick={onClick}
        className="flex h-full w-full overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {normalized.map((src, i) => (
          <SmoothImage key={`${src}_${i}`} src={src} alt={`${alt} ${i + 1}`} eager={i === 0} />
        ))}
      </div>

      {/* Pagination dots — chỉ hiện khi món có nhiều hơn 1 ảnh */}
      {normalized.length > 1 && (
        <div className="pointer-events-auto absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-slate-950/45 px-2 py-1 backdrop-blur-[2px]">
          {normalized.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={(e) => scrollTo(i, e)}
              aria-label={`Ảnh ${i + 1}`}
              className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                i === activeIdx ? 'w-4 bg-amber-400' : 'w-1.5 bg-white/75'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
};
