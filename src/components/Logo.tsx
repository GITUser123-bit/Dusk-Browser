import { duskIconForSize } from '../assets/duskIcon';

export function Logo({ size = 28, withWordmark = false }: { size?: number; withWordmark?: boolean }) {
  const src = duskIconForSize(size);
  return (
    <div className="logo-lockup" aria-label="Dusk Browser">
      <img src={src} width={size} height={size} alt="" className="logo-img" draggable={false} />
      {withWordmark && (
        <span className="logo-wordmark">
          <span className="logo-wordmark-main">Dusk</span><span className="logo-wordmark-rest">Browser</span>
        </span>
      )}
    </div>
  );
}
