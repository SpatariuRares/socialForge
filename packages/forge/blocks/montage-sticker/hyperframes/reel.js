// A sticker beside the author: it pops in fast with a little bounce, sways while it stays, and
// shrinks away before the next one.
blocks['montage-sticker'] = (scene) => {
  const at = start(scene);
  const seconds = length(scene);
  const cutout = scene.querySelector('.cutout');
  const left = scene.dataset.side === 'left';
  tl.fromTo(
    cutout,
    { opacity: 0, scale: 0.2, rotation: left ? -14 : 14 },
    { opacity: 1, scale: 1, rotation: left ? -4 : 4, duration: 0.22, ease: 'back.out(2.2)' },
    at,
  );
  tl.to(cutout, { y: -14, rotation: left ? 2 : -2, duration: Math.max(0.3, seconds - 0.4), ease: 'sine.inOut' }, at + 0.22);
  const tagged = scene.querySelector('.tag');
  if (tagged) tag(tagged, at + 0.1);
  tl.to(cutout, { opacity: 0, scale: 0.6, duration: 0.14, ease: 'power2.in' }, at + Math.max(0.25, seconds - 0.14));
};
