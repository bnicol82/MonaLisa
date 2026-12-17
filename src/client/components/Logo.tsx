import logoUrl from '../assets/logo.png';

/** The Mona Lisa mark: the league's own logo, a game-day Mona Lisa with eye black and a football. */
export function Logo({ size = 34, className = 'logo' }: { size?: number; className?: string }) {
  return <img className={className} src={logoUrl} width={size} height={size} alt="" aria-hidden="true" draggable={false} />;
}
