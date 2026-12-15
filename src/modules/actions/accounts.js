import { statusOf } from './shared.js';

// Edit account covers name, username, phone, short name and role.
export default function accountActions(row, columns) {
  const active = statusOf(row, columns) === 'active';
  return [
    { label: 'Edit account (name, short name, role)', action: 'edit-account' },
    { label: 'Update photo', action: 'update-photo' },
    { label: 'Reset password', action: 'reset-password' },
    active ? { label: 'Deactivate', action: 'deactivate', status: 'Inactive' } : { label: 'Activate', action: 'activate', status: 'Active' },
  ];
}
