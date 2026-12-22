import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Car, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { deleteVehicle, listStaffShortNames, listVehicles, myStaffRecord, saveVehicle, settingLists } from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import { PhotoPicker, PhotoStrip } from '../components/Photos.jsx';
import { isAdminRole } from '../lib/roles.js';
import { listOrDefaults } from '../lib/dropdownLists.js';
import '../insights.css';
import '../hr.css';
import '../operations.css';

// Vehicles: each staff member adds their own vehicle (with photos); the admin
// manages all of them. On a job order, choosing the team leader picks their vehicle.

const blank = staffId => ({ staff_id: staffId || '', plate_number: '', vehicle_type: '', brand_model: '', color: '', notes: '', photos: [], is_active: true });

export default function Vehicles({ user, notify }) {
  const admin = isAdminRole(user?.role);
  const client = useQueryClient();
  const vehicles = useQuery({ queryKey: ['vehicles'], queryFn: listVehicles });
  const me = useQuery({ queryKey: ['my-staff-record'], queryFn: myStaffRecord, staleTime: 10 * 60_000 });
  const staff = useQuery({ queryKey: ['staff-short-names'], queryFn: listStaffShortNames, enabled: admin });
  const types = useQuery({ queryKey: ['setting-lists', ['vehicle_types']], queryFn: () => settingLists(['vehicle_types']) });
  const [form, setForm] = useState(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const myId = me.data?.id;
  const canEdit = vehicle => admin || (myId && vehicle.staff_id === myId);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const term = search.trim().toLowerCase();
  const rows = (vehicles.data || []).filter(vehicle => !term || [vehicle.plate_number, vehicle.brand_model, vehicle.vehicle_type, vehicle.staff?.name, vehicle.color]
    .some(value => String(value || '').toLowerCase().includes(term)));

  const save = async event => {
    event.preventDefault();
    if (!form.plate_number.trim()) { notify?.('Enter the plate number.', 'error'); return; }
    if (!admin && !myId) { notify?.('Your account is not linked to a staff record. Ask the admin.', 'error'); return; }
    setBusy(true);
    try {
      await saveVehicle({ ...form, staff_id: admin ? form.staff_id : myId });
      await client.invalidateQueries({ queryKey: ['vehicles'] });
      await client.invalidateQueries({ queryKey: ['form-lookups'] });
      notify?.(`Vehicle ${form.plate_number.trim()} saved.`);
      setForm(null);
    } catch (error) { notify?.(/vehicles_plate_uq|duplicate/i.test(error.message) ? 'This plate number is already registered.' : error.message, 'error'); }
    finally { setBusy(false); }
  };
  const remove = async vehicle => {
    if (!await confirmDialog(`Delete vehicle ${vehicle.plate_number}? Job orders that used it keep their history but no longer show the vehicle.`, { title: 'Delete vehicle', confirmLabel: 'Delete', tone: 'danger' })) return;
    try { await deleteVehicle(vehicle.id); await client.invalidateQueries({ queryKey: ['vehicles'] }); notify?.('Vehicle deleted.'); }
    catch (error) { notify?.(error.message, 'error'); }
  };

  return <div className="ins-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">WORK</div><h1>Vehicles</h1>
        <p>{admin ? 'Every staff vehicle. When a team leader is chosen on a job order, their vehicle is filled in.' : 'Add your own vehicle and its photos. It is filled in on job orders where you are the team leader.'}</p></div>
    </div>
    <section className="ins-panel">
      <div className="ins-filters">
        <label className="ops-search"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search plate, model or staff" aria-label="Search vehicles" /></label>
        <span className="ins-grow" />
        <button className="primary-button" onClick={() => setForm(blank(admin ? '' : myId))}><Plus size={15} />{admin ? 'Add vehicle' : 'Add my vehicle'}</button>
      </div>
      {form && <form className="hr-form" onSubmit={save}>
        {admin && <label className="hr-field">Staff member<select value={form.staff_id || ''} onChange={e => set('staff_id', e.target.value)}>
          <option value="">— Company vehicle (no owner) —</option>
          {(staff.data || []).map(person => <option key={person.id} value={person.id}>{person.name}{person.designation ? ` · ${person.designation}` : ''}</option>)}
        </select></label>}
        <label className="hr-field">Plate number<input required maxLength={20} value={form.plate_number} onChange={e => set('plate_number', e.target.value.toUpperCase())} placeholder="e.g. 7K-1234" /></label>
        <label className="hr-field">Vehicle type<select value={form.vehicle_type || ''} onChange={e => set('vehicle_type', e.target.value)}>
          <option value="">Choose</option>{[...new Set([...listOrDefaults('vehicle_types', types.data?.vehicle_types), ...(form.vehicle_type ? [form.vehicle_type] : [])])].map(type => <option key={type}>{type}</option>)}
        </select></label>
        <label className="hr-field">Brand / model<input maxLength={60} value={form.brand_model || ''} onChange={e => set('brand_model', e.target.value)} placeholder="e.g. Toyota Hilux" /></label>
        <label className="hr-field">Colour<input maxLength={30} value={form.color || ''} onChange={e => set('color', e.target.value)} /></label>
        <label className="hr-field hr-wide">Notes<input maxLength={300} value={form.notes || ''} onChange={e => set('notes', e.target.value)} placeholder="e.g. Licence valid until 2027" /></label>
        <div className="hr-field hr-wide">Photos<PhotoPicker urls={form.photos || []} onChange={urls => set('photos', urls)} label="Photos" notify={notify} camera /></div>
        <label className="hr-field ins-check"><input type="checkbox" checked={form.is_active !== false} onChange={e => set('is_active', e.target.checked)} />In use</label>
        <div className="hr-wide hr-form-actions"><button type="button" className="secondary-button" onClick={() => setForm(null)}>Close</button><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save vehicle'}</button></div>
      </form>}
      {vehicles.isError && <p className="ins-error">{/vehicles|schema cache/i.test(vehicles.error?.message || '') ? 'Vehicles need the latest database update.' : vehicles.error?.message}</p>}
      {!vehicles.isLoading && !rows.length && <p className="ins-empty" style={{ marginTop: 12 }}>{term ? 'No vehicle matches.' : 'No vehicles yet.'}</p>}
      <div className="ops-cards">
        {rows.map(vehicle => <article key={vehicle.id} className={`ops-card${vehicle.is_active === false ? ' is-off' : ''}`}>
          <div className="ops-card-head">
            <span className="ops-card-icon"><Car size={17} /></span>
            <div><b>{vehicle.plate_number}</b><small>{[vehicle.vehicle_type, vehicle.brand_model, vehicle.color].filter(Boolean).join(' · ') || '—'}</small></div>
            {vehicle.is_active === false && <span className="hr-pill off">Not in use</span>}
          </div>
          <p className="ops-card-line">Staff: <b>{vehicle.staff?.name || 'Company vehicle'}</b>{myId && vehicle.staff_id === myId ? ' (you)' : ''}</p>
          {vehicle.notes && <p className="ops-card-line">{vehicle.notes}</p>}
          <PhotoStrip urls={vehicle.photos || []} label={`${vehicle.plate_number} photo`} />
          {canEdit(vehicle) && <div className="ins-actions">
            <button className="ins-btn" onClick={() => setForm({ ...blank(), ...vehicle, photos: vehicle.photos || [] })}><Pencil size={14} />Edit</button>
            <button className="ins-btn danger" onClick={() => remove(vehicle)}><Trash2 size={14} />Delete</button>
          </div>}
        </article>)}
      </div>
    </section>
  </div>;
}
