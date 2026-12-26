import { NavLink } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { bottomNavItems } from '../lib/bottomNav.js';

// Bar at the bottom of the screen on phones (hidden on computers by mobile.css).
export default function BottomNav({ navigation, role, menuOpen, onMenu }) {
  return (
    <nav className="bottom-nav" aria-label="Main pages">
      {bottomNavItems(navigation, role).map(({ path, label, icon: Icon }) => (
        <NavLink key={path} to={path} end={path === '/'}>
          <Icon size={22} strokeWidth={2} aria-hidden="true" /><span>{label}</span>
        </NavLink>
      ))}
      <button type="button" onClick={onMenu} aria-expanded={menuOpen} aria-controls="side-menu">
        <Menu size={22} strokeWidth={2} aria-hidden="true" /><span>Menu</span>
      </button>
    </nav>
  );
}
