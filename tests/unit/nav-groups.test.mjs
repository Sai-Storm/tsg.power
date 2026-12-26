import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navigation } from '../../src/data.js';
import { navGroups } from '../../src/lib/navGroups.js';
import { bottomNavItems } from '../../src/lib/bottomNav.js';

const shape = role => navGroups(navigation, role).map(entry => (entry.group ? `${entry.group}: ${entry.items.map(item => item.label).join(', ')}` : entry.label));

test('admin side menu: Dashboard, then groups with their pages', () => {
  const menu = shape('Admin');
  assert.deepEqual(menu.slice(0, 2), ['Dashboard', 'News & moments']);
  assert.deepEqual(menu.slice(2).map(line => line.split(':')[0]), ['Work', 'Finance', 'People & HR', 'Assets & stock', 'Reports', 'System']);
  assert.match(menu.find(line => line.startsWith('People & HR')), /Staff management, Account management, Salary management, Leave, OT & bonus/);
});

test('staff side menu has no admin pages and no empty groups', () => {
  const entries = navGroups(navigation, 'Staff');
  assert.deepEqual(entries.filter(entry => entry.group).map(entry => entry.group), ['Work', 'My money', 'People & HR', 'System']);
  const labels = entries.flatMap(entry => entry.items?.map(item => item.label) || [entry.label]);
  for (const page of ['Staff management', 'Account management', 'Settings', 'Cash board', 'Recycle bin']) assert.ok(!labels.includes(page), page);
  for (const page of ['News & moments', 'My petty cash', 'Vehicles', 'TSG Library', 'My salary', 'Leave, OT & bonus', 'My profile', 'Notifications']) assert.ok(labels.includes(page), page);
  assert.ok(entries.every(entry => !entry.group || entry.items.length));
});

test('every page in the menu is reachable exactly once', () => {
  for (const role of ['Admin', 'Staff']) {
    const paths = navGroups(navigation, role).flatMap(entry => entry.items?.map(item => item.path) || [entry.path]);
    assert.equal(new Set(paths).size, paths.length, role);
    assert.equal(paths.length, navigation.filter(item => item.path && item.roles.includes(role)).length, role);
  }
});

test('phone bottom bar: Home and three pages the role can open', () => {
  const bar = role => bottomNavItems(navigation, role).map(item => item.path);
  assert.deepEqual(bar('Admin'), ['/', '/cash-board', '/income', '/schedule']);
  assert.deepEqual(bar('Finance'), ['/', '/cash-board', '/income', '/jobs']);
  assert.deepEqual(bar('Staff'), ['/', '/jobs', '/service-reports', '/petty-cash']);
  for (const role of ['Admin', 'Finance', 'Staff']) assert.ok(bottomNavItems(navigation, role).every(item => item.icon && item.label.length <= 10), role);
});
