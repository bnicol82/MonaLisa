/** Send a photo from the phone to league chat: a preview, a caption, then send — or turn it into a meme. */
import { useEffect, useState } from 'react';
import { Laugh, Send } from 'lucide-react';
import { api } from '../api';
import { useAction } from '../hooks';
import { shrinkPhoto, type ShrunkPhoto } from '../photo';
import { Sheet } from './Sheet';
import { ErrorNote, Loading } from './ui';
import type { ChatResponse } from '../../shared/types';
import { CHAT_MAX_LENGTH } from '../../shared/rules';

export function PhotoSend({
  leagueId,
  file,
  caption,
  encode,
  onClose,
  onPosted,
  onMeme,
}: {
  leagueId: string;
  file: File | null;
  /** What's already typed in the message box. */
  caption: string;
  /** Turns @names into tags, like a typed message. */
  encode: (text: string) => string;
  onClose: () => void;
  onPosted: (res: ChatResponse) => void;
  onMeme: (file: File) => void;
}) {
  return (
    <Sheet open={file != null} onClose={onClose} title="Send a photo">
      {file && <PhotoBody key={`${file.name}-${file.size}-${file.lastModified}`} leagueId={leagueId} file={file} caption={caption} encode={encode} onPosted={onPosted} onMeme={onMeme} />}
    </Sheet>
  );
}

function PhotoBody({
  leagueId,
  file,
  caption,
  encode,
  onPosted,
  onMeme,
}: {
  leagueId: string;
  file: File;
  caption: string;
  encode: (text: string) => string;
  onPosted: (res: ChatResponse) => void;
  onMeme: (file: File) => void;
}) {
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
      const res = await api<ChatResponse>(`/leagues/${leagueId}/chat/meme`, {
        body: { data: photo.data, width: photo.width, height: photo.height, title: 'Photo', body: encode(text), photo: true },
      });
      onPosted(res);
    });

  return (
    <div className="stack-sm photo-send">
      <img className="photo-preview" src={photo.data} alt="Photo to send" width={photo.width} height={photo.height} />
      <input aria-label="Caption" placeholder="Add a caption (optional)" value={text} maxLength={CHAT_MAX_LENGTH} onChange={(e) => setText(e.target.value)} />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn btn-ghost" onClick={() => onMeme(file)}>
          <Laugh size={16} /> Make it a meme
        </button>
        <button type="button" className="btn btn-primary grow" disabled={action.busy} onClick={() => void send()}>
          <Send size={16} /> {action.busy ? 'Sending…' : 'Send to chat'}
        </button>
      </div>
      <ErrorNote error={action.error} />
    </div>
  );
}
