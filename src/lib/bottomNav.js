// Phone bottom bar: the pages each role opens most, with labels short enough to fit.
const MAIN_PAGES = {
  Admin: [['/cash-board', 'Cash'], ['/income', 'Income'], ['/schedule', 'Schedule']],
  Finance: [['/cash-board', 'Cash'], ['/income', 'Income'], ['/jobs', 'Jobs']],
  Staff: [['/jobs', 'Jobs'], ['/service-reports', 'Reports'], ['/petty-cash', 'Petty cash']],
};

/** Home plus up to three pages; only pages this role has in the menu. */
export function bottomNavItems(navigation, role) {
  return [['/', 'Home'], ...(MAIN_PAGES[role] || MAIN_PAGES.Staff)].flatMap(([path, label]) => {
    const page = navigation.find(item => item.path === path && item.roles?.includes(role));
    return page ? [{ path, label, icon: page.icon }] : [];
  });
}
