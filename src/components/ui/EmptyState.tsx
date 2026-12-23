import React from 'react';

/** Boş ekran: ne olduğunu ve sıradaki adımı söyler */
export function EmptyState({ icon, title, children, action, className = '' }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center px-6 py-14 ${className}`}>
      {icon && <span className="mb-4 grid place-items-center w-12 h-12 rounded-full bg-zinc-800/70 text-zinc-500">{icon}</span>}
      <h4 className="text-base font-semibold text-zinc-100">{title}</h4>
      {children && <p className="mt-1.5 text-sm text-zinc-400 max-w-lg text-balance">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
