import { forwardRef } from 'react';

// Shared pieces of the sign-in and reset-password pages.

/** Plain background (styled in auth.css). */
export function AuthBackdrop() {
  return <div className="auth-bg" aria-hidden="true" />;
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
