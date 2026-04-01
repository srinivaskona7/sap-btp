import { InboxIcon } from 'lucide-react';

export function EmptyState({ title = 'No data', subtitle = '' }: { title?: string; subtitle?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-12 h-12 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center mb-4">
        <InboxIcon className="h-5 w-5 text-accent" />
      </div>
      <p className="text-sm font-medium text-kyma-text">{title}</p>
      {subtitle && <p className="text-xs text-kyma-muted mt-1">{subtitle}</p>}
    </div>
  );
}
