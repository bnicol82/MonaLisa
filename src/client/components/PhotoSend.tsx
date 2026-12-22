/** Send a photo from the phone (league chat or a private message): a preview, a caption, then send — or turn it into a meme. */
import { useEffect, useState } from 'react';
import { Laugh, Send } from 'lucide-react';
import { useAction } from '../hooks';
import { shrinkPhoto, type ShrunkPhoto } from '../photo';
import { Sheet } from './Sheet';
import { ErrorNote, Loading } from './ui';
import { CHAT_MAX_LENGTH } from '../../shared/rules';

interface Props {
  /** What's already typed in the message box. */
  caption: string;
  /** Sends the shrunk photo and its caption. */
  onSend: (photo: ShrunkPhoto, caption: string) => Promise<void>;
  /** Left out where memes aren't offered. */
  onMeme?: (file: File) => void;
  title?: string;
}

export function PhotoSend({ file, onClose, title = 'Send a photo', ...props }: Props & { file: File | null; onClose: () => void }) {
  return (
    <Sheet open={file != null} onClose={onClose} title={title}>
      {file && <PhotoBody key={`${file.name}-${file.size}-${file.lastModified}`} file={file} {...props} />}
    </Sheet>
  );
}

function PhotoBody({ file, caption, onSend, onMeme }: Props & { file: File }) {
  const [photo, setPhoto] = useState<ShrunkPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(caption);
  const action = useAction();

  useEffect(() => {
    let live = true;
    shrinkPhoto(file).then(
      (p) => live && setPhoto(p),
      (e: unknown) => live && setError(e instanceof Error && e.message.startsWith('That photo') ? e.message : 'That photo couldn’t be opened. Try a different one.'),
    );
    return () => {
      live = false;
    };
  }, [file]);

  if (error) return <ErrorNote error={error} />;
  if (!photo) return <Loading label="Getting your photo ready…" />;

  const send = () =>
    action.run(async () => {
      await onSend(photo, text);
    });

  return (
    <div className="stack-sm photo-send">
      <img className="photo-preview" src={photo.data} alt="Photo to send" width={photo.width} height={photo.height} />
      <input aria-label="Caption" placeholder="Add a caption (optional)" value={text} maxLength={CHAT_MAX_LENGTH} onChange={(e) => setText(e.target.value)} />
      <div className="row" style={{ gap: 8 }}>
        {onMeme && (
          <button type="button" className="btn btn-ghost" onClick={() => onMeme(file)}>
            <Laugh size={16} /> Make it a meme
          </button>
        )}
        <button type="button" className="btn btn-primary grow" disabled={action.busy} onClick={() => void send()}>
          <Send size={16} /> {action.busy ? 'Sending…' : 'Send photo'}
        </button>
      </div>
      <ErrorNote error={action.error} />
    </div>
  );
}
