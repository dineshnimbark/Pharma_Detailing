import React, { useState } from 'react';
import { FileImage } from 'lucide-react';
import { useBlobUrl } from '../hooks/useBlobUrl';

interface BlobImageProps {
  blob: Blob | null | undefined;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  draggable?: boolean;
}

export const BlobImage: React.FC<BlobImageProps> = ({
  blob,
  alt,
  className = '',
  fallbackTitle,
  draggable = false,
}) => {
  const url = useBlobUrl(blob);
  const [errored, setErrored] = useState(false);

  if (!url || errored) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#f2f4f6] text-[#404944] select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <FileImage className="h-8 w-8 text-[#0d9488] opacity-70" />
        {fallbackTitle && (
          <span className="mt-2 max-w-[85%] truncate text-xs font-medium text-[#404944]">
            {fallbackTitle}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      draggable={draggable}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
};
