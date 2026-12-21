import { Repeat } from 'lucide-react';

/** Product mark: an amber tile with a rotation symbol. */
export function AppMark({ size = 36 }: { size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-md bg-brand text-[#24364B]" style={{ width: size, height: size }} aria-hidden>
      <Repeat size={Math.round(size * 0.52)} strokeWidth={2.4} />
    </span>
  );
}
