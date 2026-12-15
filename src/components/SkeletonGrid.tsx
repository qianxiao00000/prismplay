import React from 'react';

export const SkeletonGrid: React.FC<{ count?: number }> = ({ count = 12 }) => {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="flex flex-col">
          <div className="aspect-[2/3] w-full rounded-xl skeleton-shimmer border border-white/[0.04]" />
          <div className="h-3.5 w-4/5 rounded skeleton-shimmer mt-2.5" />
          <div className="h-3 w-3/5 rounded skeleton-shimmer mt-1.5" />
        </div>
      ))}
    </div>
  );
};
