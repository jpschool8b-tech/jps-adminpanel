import { useEffect, useState } from 'react';
import { User } from 'lucide-react';

export type StudentAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

interface StudentAvatarProps {
  name: string;
  src?: string | null;
  size?: StudentAvatarSize;
  shape?: 'circle' | 'rounded';
  className?: string;
  alt?: string;
  onClick?: () => void;
  title?: string;
}

const SIZE_CLASSES: Record<StudentAvatarSize, { box: string; text: string; icon: string }> = {
  xs: { box: 'h-7 w-7', text: 'text-[10px]', icon: 'h-3.5 w-3.5' },
  sm: { box: 'h-9 w-9', text: 'text-xs', icon: 'h-4 w-4' },
  md: { box: 'h-11 w-11', text: 'text-sm', icon: 'h-5 w-5' },
  lg: { box: 'h-16 w-16', text: 'text-lg', icon: 'h-7 w-7' },
  xl: { box: 'h-24 w-24', text: 'text-2xl', icon: 'h-10 w-10' },
  '2xl': { box: 'h-32 w-32', text: 'text-3xl', icon: 'h-12 w-12' },
};

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function StudentAvatar({
  name,
  src,
  size = 'sm',
  shape = 'circle',
  className = '',
  alt,
  onClick,
  title,
}: StudentAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const metrics = SIZE_CLASSES[size];
  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-xl';
  const showImage = Boolean(src && !imgFailed);
  const initials = getInitials(name);

  const content = showImage ? (
    <img
      src={src ?? undefined}
      alt={alt || `${name || 'Student'} profile photo`}
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className="h-full w-full object-cover"
    />
  ) : initials ? (
    <span className={`font-display font-bold tracking-tight select-none ${metrics.text}`}>
      {initials}
    </span>
  ) : (
    <User className={metrics.icon} aria-hidden="true" />
  );

  const sharedClasses = `relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-erp-border bg-erp-accent-soft text-erp-accent-text ${metrics.box} ${radiusClass} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={title || `Preview photo for ${name || 'student'}`}
        className={`${sharedClasses} cursor-pointer transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-erp-accent`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={sharedClasses} title={title} aria-label={alt || `${name || 'Student'} avatar`}>
      {content}
    </div>
  );
}
