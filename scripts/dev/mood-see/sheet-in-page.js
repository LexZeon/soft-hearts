// Two rows of eight: her whole body over the 12 seconds, her face at the same moments. No words in the picture (./booth.ts gives this to page.evaluate as text).
async shots => {
  const load = async data => createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/png' }));
  const cell = 320, h = shots[0].h, c = document.createElement('canvas'); c.width = cell * shots.length; c.height = h + cell;
  const g = c.getContext('2d'); g.fillStyle = shots[0].shade ?? '#8898a6'; g.fillRect(0, 0, c.width, c.height);
  for (const [i, s] of shots.entries()) {
    g.save(); g.beginPath(); g.rect(i * cell, 0, cell, h); g.clip(); g.drawImage(await load(s.body), i * cell + (cell - s.w) / 2, 0); g.restore();
    g.drawImage(await load(s.face), i * cell, h);
  }
  return c.toDataURL('image/png').split(',')[1];
}
