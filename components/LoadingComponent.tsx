
import React from 'react';

interface LoadingComponentProps {
  stage: string;
  progress: number;
  /** Keep visible while scrolling company preview content during long-running analysis. */
  sticky?: boolean;
}

export const LoadingComponent: React.FC<LoadingComponentProps> = ({ stage, progress, sticky = false }) => {
  return (
    <div
      className={`w-full max-w-2xl mx-auto my-8 p-6 bg-[#F5F5F7] rounded-lg shadow-md fade-in ${
        sticky ? 'sticky top-20 z-10 border border-slate-900/10 backdrop-blur-sm' : ''
      }`}
    >
      <div className="flex justify-between items-center mb-2">
        <p className="text-sm font-medium text-[#0066CC]">{stage}</p>
        <p className="text-sm font-semibold text-[#1D1D1F]">{Math.round(progress)}%</p>
      </div>
      <div className="w-full bg-slate-200/80 rounded-full h-2.5">
        <div
          className="bg-blue-500 h-2.5 rounded-full transition-all duration-500 ease-out"
          style={{ width: `${progress}%` }}
        ></div>
      </div>
    </div>
  );
};
