/**
 * Shared role/staffRole access rules for navigation, header links, and tests.
 */
export const canAccessLink = (link, user) => {
  if (!user || !link || !Array.isArray(link.roles)) return false;
  if (!link.roles.includes(user.role)) return false;

  if (link.staffRoles) {
    return link.staffRoles.includes(user.staffRole);
  }

  return true;
};

export const filterNavbarLinks = (groups, user) =>
  (groups || [])
    .map((group) => ({
      ...group,
      links: (group.links || []).filter((link) => canAccessLink(link, user)),
    }))
    .filter((group) => group.links.length > 0);

export const filterLinks = (links, user) =>
  (links || []).filter((link) => canAccessLink(link, user));

export const getHeaderAccess = (user) => {
  const role = user?.role;

  return {
    canAccessWallet: ["user", "staff", "admin"].includes(role),
    canAccessSettings: role === "staff" || role === "admin",
  };
};
