import { forwardRef } from 'react';

// Shared pieces of the sign-in and reset-password pages.

/** Animated background: drifting aurora light, a fading grid and power lines with travelling pulses. */
export function AuthBackdrop() {
  const lines = [
    'M-40 690 C 240 610, 420 760, 700 650 S 1140 520, 1480 600',
    'M-40 260 C 260 330, 520 170, 820 250 S 1220 380, 1480 300',
    'M180 940 C 260 700, 520 640, 640 470 S 900 180, 1120 -40',
  ];
  return <div className="auth-bg" aria-hidden="true">
    <span className="auth-aurora auth-aurora-1" />
    <span className="auth-aurora auth-aurora-2" />
    <span className="auth-aurora auth-aurora-3" />
    <div className="auth-grid" />
    <svg className="auth-lines" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="auth-pulse" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#38bdf8" stopOpacity="0" />
          <stop offset=".5" stopColor="#7dd3fc" />
          <stop offset="1" stopColor="#818cf8" stopOpacity="0" />
        </linearGradient>
      </defs>
      {lines.map((d, index) => <g key={d}>
        <path d={d} className="auth-line-base" />
        <path d={d} className={`auth-line-pulse auth-line-pulse-${index + 1}`} stroke="url(#auth-pulse)" pathLength="1000" />
      </g>)}
    </svg>
    <div className="auth-noise" />
  </div>;
}

/** Input with a leading icon and a label that sits inside the box and floats up on focus or once filled. */
export const AuthInput = forwardRef(function AuthInput({ id, label, icon: Icon, invalid, children, className = '', ...input }, ref) {
  return <div className={`auth-input${invalid ? ' is-invalid' : ''}${children ? ' has-action' : ''} ${className}`.trim()}>
    {Icon && <Icon className="auth-input-icon" size={18} aria-hidden="true" />}
    <input ref={ref} id={id} placeholder={input.placeholder || ' '} aria-invalid={invalid || undefined} {...input} />
    <label htmlFor={id}>{label}</label>
    {children}
  </div>;
});
