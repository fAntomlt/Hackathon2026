import React from 'react';

// Storm cloud outline with a lightning bolt (the Audra 404 mark)
export const Audra404Mark: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 64 56" className={className} aria-hidden="true">
    <path
      d="M17 40h-3a11 11 0 0 1-1.6-21.9A15 15 0 0 1 41.5 13 12 12 0 0 1 52 40h-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M34 21 20 39h9l-5 15 16-20h-9l3-13z" fill="#1ec8ff" />
  </svg>
);

/** "Audra 404" wordmark: white cloud and "Audra", sky-blue bolt and "404". */
export const Audra404Logo: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-center gap-2 ${className}`} aria-label="Audra 404">
    <Audra404Mark className="h-7 w-8 text-slate-50" />
    <span className="font-extrabold text-[19px] tracking-tight leading-none text-slate-50">
      Audra <span className="text-[#1ec8ff]">404</span>
    </span>
  </span>
);
