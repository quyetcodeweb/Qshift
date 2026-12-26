// Keep earlier positions filled when a multi-role employee is needed elsewhere.
// An occupied position changes hands only if a qualified replacement is found.
export function matchRoles(roles, employeeIds, qualifications, matches, mode) {
  const candidates = new Map();
  for (const role of roles) {
    candidates.set(role.role_id, employeeIds.filter((id) =>
      qualifications.get(id)?.has(role.role_id),
    ));
  }

  function place(roleId, visited) {
    if (visited.has(roleId)) return false;
    visited.add(roleId);
    const eligible = candidates.get(roleId);
    const free = eligible.find((id) => !matches.has(id));
    if (free !== undefined) {
      matches.set(free, roleId);
      return true;
    }
    for (const id of eligible) {
      if (place(matches.get(id), visited)) {
        matches.set(id, roleId);
        return true;
      }
    }
    return false;
  }

  const ordered = roles.filter((role) => role.mode === mode).sort((a, b) =>
    candidates.get(a.role_id).length - candidates.get(b.role_id).length,
  );
  for (const role of ordered) {
    while (role.shortfall && place(role.role_id, new Set())) {
      role.assigned++;
      role.shortfall--;
    }
  }
}
