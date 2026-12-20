import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { navGroups } from '../lib/navGroups.js';

const STORE_KEY = 'tsg-nav-open';

const isActivePath = (path, pathname) => (path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`));

function readOpen() {
  try { return new Set(JSON.parse(localStorage.getItem(STORE_KEY) || '[]')); } catch { return new Set(); }
}

export default function NavMenu({ navigation, role, unread = 0, unreadLabel = '', onNavigate }) {
  const { pathname } = useLocation();
  const entries = navGroups(navigation, role);
  const activeGroup = entries.find(entry => entry.group && entry.items.some(item => isActivePath(item.path, pathname)))?.group;
  const [open, setOpen] = useState(readOpen);

  // The group of the page you are on always opens.
  useEffect(() => {
    if (activeGroup) setOpen(current => (current.has(activeGroup) ? current : new Set(current).add(activeGroup)));
  }, [activeGroup]);
  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify([...open])); } catch { /* private mode */ }
  }, [open]);

  const toggle = name => setOpen(current => {
    const next = new Set(current);
    if (next.has(name)) next.delete(name); else next.add(name);
    return next;
  });

  const count = path => (path === '/notifications' && unread > 0
    ? <i className="nav-count" aria-label={`${unread} unread`}>{unreadLabel}</i>
    : null);

  return entries.map(entry => {
    if (!entry.group) {
      return (
        <NavLink key={entry.path} to={entry.path} end={entry.path === '/'} onClick={onNavigate} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <span className="nav-icon"><entry.icon size={18} strokeWidth={1.9} /></span><span className="nav-text">{entry.label}</span>{count(entry.path)}
        </NavLink>
      );
    }
    const isOpen = open.has(entry.group);
    const id = `nav-group-${entry.group.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const hasUnread = !isOpen && entry.items.some(item => item.path === '/notifications') && unread > 0;
    const Icon = entry.icon;
    return (
      <div className={`nav-group ${isOpen ? 'open' : ''} ${entry.group === activeGroup ? 'has-active' : ''}`} key={entry.group}>
        <button type="button" className="nav-item nav-group-toggle" aria-expanded={isOpen} aria-controls={id} onClick={() => toggle(entry.group)}>
          <span className="nav-icon">{Icon && <Icon size={18} strokeWidth={1.9} />}</span>
          <span className="nav-text">{entry.group}</span>
          {hasUnread && <i className="nav-count" aria-label={`${unread} unread`}>{unreadLabel}</i>}
          <ChevronDown className="nav-chevron" size={16} aria-hidden="true" />
        </button>
        {/* Always there so it can open and close smoothly; hidden (also from the keyboard) while closed. */}
        <div className={`nav-sub-wrap${isOpen ? ' open' : ''}`}><div className="nav-sub-clip">
          <div className="nav-sub" id={id} role="group" aria-label={entry.group}>
            {entry.items.map(item => (
              <NavLink key={item.path} to={item.path} end onClick={onNavigate} className={({ isActive }) => `nav-subitem ${isActive ? 'active' : ''}`}>
                <item.icon size={16} strokeWidth={1.9} aria-hidden="true" /><span className="nav-text">{item.label}</span>{count(item.path)}
              </NavLink>
            ))}
          </div>
        </div></div>
      </div>
    );
  });
}
