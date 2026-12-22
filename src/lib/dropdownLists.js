// Every dropdown list that the admin can change in Settings > Dropdown lists.
// Each list is one setting (one choice per line). When a list has never been
// saved, the forms use the defaults below. Statuses are not here on purpose:
// the app's steps (approve, pay, close...) depend on their exact words.

export const DROPDOWN_GROUPS = [
  {
    title: 'Jobs and customers',
    lists: [
      { key: 'job_types', label: 'Job types (quotations)', defaults: ['Repair', 'Maintenance', 'Installation', 'Inspection', 'Other'] },
      { key: 'payment_terms', label: 'Payment terms', defaults: ['Cash', 'Advance', '15 days', '30 days', 'Custom'] },
      { key: 'machine_types', label: 'Machine types', defaults: ['Generator', 'Engine', 'Alternator', 'Pump', 'Compressor', 'Chiller', 'Other'] },
      { key: 'capacity_units', label: 'Machine capacity units', defaults: ['kVA', 'kW', 'HP', 'L/min', 'Other'] },
      { key: 'fuel_types', label: 'Fuel types', defaults: ['Diesel', 'Gas', 'Petrol', 'Electric', 'Other'] },
    ],
  },
  {
    title: 'Stock and purchasing',
    lists: [
      { key: 'units_of_measure', label: 'Units of measure (UOM)', defaults: ['pcs', 'set', 'box', 'pair', 'roll', 'm', 'ft', 'kg', 'L', 'gal', 'hour', 'lot'] },
      { key: 'supplier_types', label: 'Supplier types', defaults: ['Parts', 'Service', 'Contractor', 'General'] },
      { key: 'asset_categories', label: 'Asset categories', defaults: ['Vehicle', 'Plant / machinery', 'IT', 'Furniture', 'Tools', 'Other'] },
      { key: 'asset_conditions', label: 'Asset conditions', defaults: ['New', 'Good', 'Needs repair', 'Retired'] },
      { key: 'vehicle_types', label: 'Vehicle types', defaults: ['Car', 'Van', 'Pickup', 'Truck', 'Motorbike', 'Other'] },
    ],
  },
  {
    title: 'Money',
    lists: [
      { key: 'payment_methods', label: 'Payment methods', defaults: ['Cash', 'Bank Transfer', 'Mobile Banking', 'Other'] },
      { key: 'expense_categories', label: 'Expense categories', defaults: ['Travel', 'Fuel', 'Meals', 'Accommodation', 'Materials', 'Job', 'Office', 'Other'] },
      { key: 'office_expense_types', label: 'Office expense types', defaults: ['Rent', 'Electricity', 'Internet', 'Stationery', 'Cleaning', 'Other'] },
      { key: 'petty_cash_expense_types', label: 'Petty cash expense types', defaults: ['Parts', 'Tip money', 'Repair', 'Labor'] },
    ],
  },
  {
    title: 'People',
    lists: [
      { key: 'leave_types', label: 'Leave types', defaults: ['Casual leave', 'Medical leave', 'Earned leave', 'Unpaid leave'] },
      { key: 'blood_groups', label: 'Blood groups (ID card)', defaults: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
      { key: 'celebration_occasions', label: 'Celebration card occasions', defaults: ['Christmas', 'New Year', 'Company anniversary', 'Thingyan', 'Thadingyut', 'Other'] },
    ],
  },
];

export const DROPDOWN_LISTS = DROPDOWN_GROUPS.flatMap(group => group.lists);
export const DROPDOWN_KEYS = DROPDOWN_LISTS.map(list => list.key);
const BY_KEY = Object.fromEntries(DROPDOWN_LISTS.map(list => [list.key, list]));

/** The defaults of a list (empty when the key is unknown). */
export const dropdownDefaults = key => BY_KEY[key]?.defaults || [];

/** "a\nb\n a \n\nc" -> ['a', 'b', 'c']: trimmed, no empty lines, no repeats (case ignored). */
export function cleanList(text) {
  const seen = new Set();
  return String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(line => {
    const key = line.toLowerCase();
    if (!line || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The saved list, or the defaults when it was never saved or is empty. */
export function listOrDefaults(key, saved) {
  const list = Array.isArray(saved) ? saved : cleanList(saved);
  return list.length ? list : dropdownDefaults(key);
}
