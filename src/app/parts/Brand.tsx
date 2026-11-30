export function Brand({ dark }: { dark?: boolean }) {
  return (
    <span className={`brand${dark ? ' dark' : ''}`}>
      <i><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"><path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" /></svg></i>
      FitLife Club
    </span>
  );
}
