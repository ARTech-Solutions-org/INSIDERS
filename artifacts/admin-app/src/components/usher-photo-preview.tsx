import { useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export function UsherPhotoPreview({
  fullName,
  photoUrl,
  photoLabel = 'Profile photo',
  avatarClassName,
  fallbackClassName,
}: {
  fullName: string;
  photoUrl?: string | null;
  photoLabel?: string;
  avatarClassName?: string;
  fallbackClassName?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const photoDescription = `${photoLabel} of ${fullName}`;
  return <Dialog onOpenChange={open => { if (open) setImageFailed(false); }}>
    <DialogTrigger asChild>
      <button type="button" disabled={!photoUrl} aria-label={`View ${photoDescription}`}
        title={photoUrl ? `View ${photoLabel.toLowerCase()}` : 'No photo available'}
        className="shrink-0 cursor-zoom-in rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-default">
        <Avatar className={cn('h-9 w-9', avatarClassName)}>
          <AvatarImage src={photoUrl || undefined} alt={fullName} />
          <AvatarFallback className={cn('bg-primary/10 text-primary', fallbackClassName)}>
            {fullName.charAt(0) || 'U'}
          </AvatarFallback>
        </Avatar>
      </button>
    </DialogTrigger>
    <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{fullName}</DialogTitle>
        <DialogDescription className="sr-only">{photoDescription}</DialogDescription>
      </DialogHeader>
      {imageFailed ? <p role="alert" className="p-8 text-center text-muted-foreground">Unable to load this photo. Please close the preview and try again.</p>
        : <img src={photoUrl || undefined} alt={photoDescription}
            className="max-h-[65vh] w-full object-contain" onError={() => setImageFailed(true)} />}
    </DialogContent>
  </Dialog>;
}
