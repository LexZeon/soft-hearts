/** A media stream's tracks: stopped together, and watched for a device that goes away. Moved out of MediaInput.ts (its 40 KB limit). */
export function stopStream(stream: MediaStream | null): void { stream?.getTracks().forEach(track => track.stop()); }
/** Calls `ended` when any track ends by itself; the returned function stops watching. */
export function watchTracks(stream: MediaStream, ended: () => void): () => void {
  const tracks = stream.getTracks();
  for (const track of tracks) track.addEventListener('ended', ended);
  return () => { for (const track of tracks) track.removeEventListener('ended', ended); };
}
