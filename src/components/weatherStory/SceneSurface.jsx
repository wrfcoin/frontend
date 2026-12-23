// Keep the still mounted behind the canvas, including when graphics fail.
export default function SceneSurface({ canvas, poster, theme }) {
  return (
    <>
      <picture>
        <source media="(max-width: 800px)" srcSet={poster + 'phone-' + theme + '.webp'} />
        <img src={poster + 'desktop-' + theme + '.webp'} alt="" />
      </picture>
      <canvas ref={canvas} aria-hidden="true" />
    </>
  );
}
